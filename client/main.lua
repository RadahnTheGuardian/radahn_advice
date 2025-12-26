--[[
radahn_tablon
Copyright (c) 2025 Radahan. All rights reserved.
Licensed under the Radahan Personal Use License. See LICENSE.
You may use/modify on your server, but you may NOT redistribute/sell/transfer.
]]

---@diagnostic disable: undefined-global

local RESOURCE = GetCurrentResourceName()

local function dump(label, data)
	print(('^3[%s]^7 %s'):format(RESOURCE, label))
	if data ~= nil then
		local ok, encoded = pcall(function() return json.encode(data) end)
		if ok then
			print(encoded)
		else
			print('<<no-json>>')
		end
	end
end

local function setUI(show, payload)
	SetNuiFocus(show, show)
	SetNuiFocusKeepInput(false)
	SendNUIMessage({
		action = 'toggle',
		show = show,
		payload = payload or {}
	})
end

local function setAdminUI(show, payload)
	SetNuiFocus(show, show)
	SetNuiFocusKeepInput(false)
	SendNUIMessage({
		action = 'adminToggle',
		show = show,
		payload = payload or {}
	})
end

local spawnedBoards = {}
local placing = { active = false }

local function getDefaultBoardModel()
	return 'prop_noticeboard_01'
end

local function ensureModel(model)
	local hash = joaat(model)
	if not IsModelInCdimage(hash) then return false end
	RequestModel(hash)
	local timeout = GetGameTimer() + 5000
	while not HasModelLoaded(hash) do
		Wait(0)
		if GetGameTimer() > timeout then return false end
	end
	return true
end


local function deleteSpawnedBoard(boardId)
	local entry = spawnedBoards[boardId]
	if not entry then return end
	if exports.ox_target and entry.targetAdded and entry.entity then
		pcall(function()
			if exports.ox_target.removeLocalEntity then
				exports.ox_target:removeLocalEntity(entry.entity)
			end
		end)
	end
	if entry.entity and DoesEntityExist(entry.entity) then
		DeleteEntity(entry.entity)
	end
	spawnedBoards[boardId] = nil
end

local function spawnOrUpdateBoard(board)
	if type(board) ~= 'table' then return end
	local boardId = board.id
	if type(boardId) ~= 'string' or boardId == '' then return end

	deleteSpawnedBoard(boardId)

	local data = board.data
	if type(data) ~= 'table' or type(data.coords) ~= 'table' then
		return
	end
	local x, y, z = tonumber(data.coords.x), tonumber(data.coords.y), tonumber(data.coords.z)
	if not x or not y or not z then return end
	local heading = tonumber(data.heading) or 0.0
	local model = (type(data.model) == 'string' and data.model ~= '' and data.model) or getDefaultBoardModel()

	if not ensureModel(model) then
		dump('spawnOrUpdateBoard: invalid model', { boardId = boardId, model = model })
		return
	end

	local obj = CreateObjectNoOffset(joaat(model), x, y, z, false, false, false)
	-- Reforzar coords: algunos props pueden moverse 1 frame al spawnear/streaming.
	SetEntityCoordsNoOffset(obj, x + 0.0, y + 0.0, z + 0.0, false, false, false)
	SetEntityHeading(obj, heading)
	FreezeEntityPosition(obj, true)
	SetEntityAsMissionEntity(obj, true, false)
	SetModelAsNoLongerNeeded(joaat(model))

	if exports.ox_target and exports.ox_target.addLocalEntity then
		pcall(function()
			exports.ox_target:addLocalEntity(obj, {
				{
					name = ('radahn_tablon_open_%s'):format(boardId),
					icon = 'fa-solid fa-clipboard',
					label = board.label or 'Abrir Tablón',
					distance = 2.0,
					onSelect = function()
						setUI(true, {
							location = boardId,
							serverId = GetPlayerServerId(PlayerId())
						})
					end
				}
			})
		end)
		spawnedBoards[boardId] = { entity = obj, targetAdded = true }
	else
		spawnedBoards[boardId] = { entity = obj, targetAdded = false }
	end
end

local function loadBoards()
	local resp = lib.callback.await('radahn_tablon:getBoards', false)
	if not resp or not resp.ok then
		dump('getBoards failed', resp)
		return
	end
	local keys = {}
	for boardId, _ in pairs(spawnedBoards) do
		keys[#keys + 1] = boardId
	end
	for i = 1, #keys do
		deleteSpawnedBoard(keys[i])
	end
	for _, b in ipairs(resp.boards or {}) do
		spawnOrUpdateBoard(b)
	end
end

local function rotationToDirection(rot)
	local z = math.rad(rot.z)
	local x = math.rad(rot.x)
	local num = math.abs(math.cos(x))
	return vector3(-math.sin(z) * num, math.cos(z) * num, math.sin(x))
end

local function raycastFromCamera(distance)
	distance = distance or 10.0
	local camCoord = GetGameplayCamCoord()
	local camRot = GetGameplayCamRot(2)
	local dir = rotationToDirection(camRot)
	local dest = camCoord + (dir * distance)
	local ray = StartShapeTestRay(camCoord.x, camCoord.y, camCoord.z, dest.x, dest.y, dest.z, 1, PlayerPedId(), 0)
	local _, hit, endCoords = GetShapeTestResult(ray)
	if hit == 1 then
		return true, endCoords
	end
	return false, dest
end

local function stopPlacement(cancelled)
	local shouldReopenAdmin = placing.reopenAdmin == true
	local cleanupOnCancel = placing.cleanupOnCancel == true
	local boardId = placing.boardId
	local wasCancelled = cancelled == true

	placing.active = false
	if placing.ghost and DoesEntityExist(placing.ghost) then
		DeleteEntity(placing.ghost)
	end
	placing.ghost = nil
	placing.boardId = nil
	placing.model = nil
	placing.heading = 0.0
	placing.reopenAdmin = false
	placing.cleanupOnCancel = false
	pcall(function()
		if exports.radahn_textui and exports.radahn_textui.HideRadahnTextUI then
			exports.radahn_textui:HideRadahnTextUI()
		end
	end)
	if not cancelled then
		dump('placement', { done = true })
	end

	CreateThread(function()
		if cleanupOnCancel and wasCancelled and type(boardId) == 'string' and boardId ~= '' then
			local resp = lib.callback.await('radahn_tablon:admin_deleteBoard', false, { boardId = boardId })
			if lib and lib.notify then
				if resp and resp.ok then
					lib.notify({ type = 'info', description = 'Creación cancelada: tablón eliminado.' })
				else
					lib.notify({ type = 'error', description = (resp and resp.error) or 'No se pudo eliminar el tablón cancelado' })
				end
			end
		end

		if shouldReopenAdmin then
			local st = lib.callback.await('radahn_tablon:admin_getPanelState', false)
			if st and st.ok and st.isAdmin == true then
				setAdminUI(true, st)
			end
		end
	end)
end

local function startPlacement(boardId, model)
	if placing.active then return end
	placing.active = true
	placing.boardId = boardId
	placing.model = model
	placing.heading = 0.0
	placing.reopenAdmin = false
	placing.cleanupOnCancel = false

	if not ensureModel(model) then
		stopPlacement(true)
		dump('placement', { error = 'invalid model', model = model })
		return
	end

	local _, pos = raycastFromCamera(6.0)
	placing.ghost = CreateObjectNoOffset(joaat(model), pos.x, pos.y, pos.z, false, false, false)
	SetEntityAlpha(placing.ghost, 160, false)
	SetEntityCollision(placing.ghost, false, false)
	FreezeEntityPosition(placing.ghost, true)
	SetEntityAsMissionEntity(placing.ghost, true, false)

	pcall(function()
		if exports.radahn_textui and exports.radahn_textui.OpenRadahnTextUI then
			exports.radahn_textui:OpenRadahnTextUI([[ 
- Presiona ~INPUT_JUMP~ para colocar
- Presiona ~Q~ o ~SCROLL~ para girar
- Presiona ~BACKSPACE~ para cancelar
]], {
				position = 'right-center',
				fontFamily = "'Inter', sans-serif",
				backgroundColor = '#1e1e1e',
				textColor = '#e10600',
				fontSize = '18px',
				fontWeight = '500',
				padding = '12px 16px',
				borderRadius = '6px',
				maxWidth = '420px',
				lineHeight = '1.2',
				icon = 'fa-regular fa-circle',
				iconColor = '#e10600',
				iconAnimation = 'beat',
				alignIcon = 'center',
				keyStyle = {
					backgroundColor = '#2a2a2a',
					color = '#ffffff',
					fontSize = '12px',
					fontWeight = '700',
					padding = 'undefined',
					borderRadius = 'undefined',
					borderWidth = '1px',
					borderColor = '#ffffff'
				}
			})
		end
	end)

	CreateThread(function()
		while placing.active do
			Wait(0)
			DisableControlAction(0, 24, true) -- attack
			DisableControlAction(0, 25, true) -- aim
			DisableControlAction(0, 142, true)
			DisableControlAction(0, 257, true)

			local hit, coords = raycastFromCamera(8.0)
			if placing.ghost and DoesEntityExist(placing.ghost) then
				SetEntityCoordsNoOffset(placing.ghost, coords.x, coords.y, coords.z, false, false, false)
				SetEntityHeading(placing.ghost, placing.heading)
			end

			-- rotate
			if IsControlJustPressed(0, 44) then -- Q
				placing.heading = (placing.heading - 5.0) % 360.0
			end
			if IsControlJustPressed(0, 22) then -- INPUT_JUMP (Space) confirm
				local final = coords
				if placing.ghost and DoesEntityExist(placing.ghost) then
					local g = GetEntityCoords(placing.ghost)
					if g then final = g end
				end
				local payload = {
					boardId = placing.boardId,
					data = {
						coords = { x = final.x, y = final.y, z = final.z },
						heading = placing.heading,
						model = placing.model
					}
				}
				local resp = lib.callback.await('radahn_tablon:setBoardPlacement', false, payload)
				if not resp or not resp.ok then
					if lib and lib.notify then
						lib.notify({ type = 'error', description = resp and resp.error or 'No se pudo guardar' })
					end
					stopPlacement(true)
				else
					if lib and lib.notify then
						lib.notify({ type = 'success', description = 'Cartel guardado y sincronizado' })
					end
					stopPlacement(false)
				end
			end
			if IsControlJustPressed(0, 177) then -- backspace
				stopPlacement(true)
			end
			if IsControlJustPressed(0, 15) then -- mouse wheel up
				placing.heading = (placing.heading + 5.0) % 360.0
			end
			if IsControlJustPressed(0, 14) then -- mouse wheel down
				placing.heading = (placing.heading - 5.0) % 360.0
			end
		end
	end)
end

RegisterNUICallback('adminBeginPlacement', function(data, cb)
	dump('nui:adminBeginPlacement', data)
	if type(data) ~= 'table' then
		cb({ ok = false, error = 'payload inválido' })
		return
	end
	local boardId = tostring(data.boardId or '')
	local model = tostring(data.model or '')
	if boardId == '' then
		cb({ ok = false, error = 'boardId inválido' })
		return
	end
	if model == '' then model = getDefaultBoardModel() end

	-- cerrar panel para permitir controles del juego durante el placement
	setAdminUI(false)
	Wait(50)
	placing.reopenAdmin = true
	placing.cleanupOnCancel = true
	startPlacement(boardId, model)

	cb({ ok = true })
end)



-- NUI -> CLIENT
RegisterNUICallback('ready', function(data, cb)
	dump('nui:ready', data)
	cb({ ok = true, resource = RESOURCE })
end)

RegisterNUICallback('close', function(data, cb)
	dump('nui:close', data)
	setUI(false)
	cb({ ok = true })
end)

RegisterNUICallback('adminClose', function(data, cb)
	dump('nui:adminClose', data)
	setAdminUI(false)
	cb({ ok = true })
end)

RegisterNUICallback('adminUpdatePermission', function(data, cb)
	dump('nui:adminUpdatePermission', data)
	local resp = lib.callback.await('radahn_tablon:admin_setPermission', false, data)
	cb(resp)
end)

RegisterNUICallback('adminRequestState', function(data, cb)
	dump('nui:adminRequestState', data)
	local resp = lib.callback.await('radahn_tablon:admin_getPanelState', false)
	cb(resp)
end)

RegisterNUICallback('adminListLogos', function(data, cb)
	dump('nui:adminListLogos', data)
	local resp = lib.callback.await('radahn_tablon:admin_listLogos', false)
	cb(resp)
end)

RegisterNUICallback('adminCreateBoard', function(data, cb)
	dump('nui:adminCreateBoard', data)
	local resp = lib.callback.await('radahn_tablon:admin_createBoard', false, data)
	cb(resp)
end)

RegisterNUICallback('adminDeleteBoard', function(data, cb)
	dump('nui:adminDeleteBoard', data)
	local resp = lib.callback.await('radahn_tablon:admin_deleteBoard', false, data)
	cb(resp)
end)

RegisterNUICallback('adminGoToBoard', function(data, cb)
	dump('nui:adminGoToBoard', data)
	if type(data) ~= 'table' or type(data.coords) ~= 'table' then
		cb({ ok = false, error = 'coords inválidas' })
		return
	end
	local x, y = tonumber(data.coords.x), tonumber(data.coords.y)
	if not x or not y then
		cb({ ok = false, error = 'coords inválidas' })
		return
	end
	-- Limpia el waypoint anterior (si existe) y marca el nuevo
	pcall(function() SetWaypointOff() end)
	SetNewWaypoint(x + 0.0, y + 0.0)
	if lib and lib.notify then
		lib.notify({ type = 'success', description = 'Waypoint marcado.' })
	end
	cb({ ok = true })
end)

RegisterNUICallback('requestState', function(data, cb)
	dump('nui:requestState', data)
	local boardId = (type(data) == 'table' and data.boardId) or 'police'
	local resp = lib.callback.await('radahn_tablon:getState', false, boardId)
	dump('server:getState', resp)
	cb(resp)
end)

RegisterNUICallback('requestOpen', function(data, cb)
	dump('nui:requestOpen', data)
	local boardId = (type(data) == 'table' and data.boardId) or 'police'
	setUI(true, {
		location = boardId,
		serverId = GetPlayerServerId(PlayerId())
	})
	cb({ ok = true })
end)

RegisterNUICallback('publish', function(data, cb)
	dump('nui:publish', data)
	local resp = lib.callback.await('radahn_tablon:publish', false, data)
	dump('server:publish', resp)
	cb(resp)
end)

RegisterNUICallback('delete', function(data, cb)
	dump('nui:delete', data)
	local resp = lib.callback.await('radahn_tablon:delete', false, data)
	dump('server:delete', resp)
	cb(resp)
end)

RegisterNetEvent('radahn_tablon:slotUpdate', function(msg)
	dump('net:slotUpdate', msg)
	SendNUIMessage({
		action = 'slotUpdate',
		payload = msg
	})
end)

RegisterNetEvent('radahn_tablon:boardUpdate', function(msg)
	dump('net:boardUpdate', msg)
	if type(msg) ~= 'table' or type(msg.board) ~= 'table' then return end
	spawnOrUpdateBoard(msg.board)
end)

RegisterNetEvent('radahn_tablon:boardDelete', function(msg)
	dump('net:boardDelete', msg)
	if type(msg) ~= 'table' or type(msg.boardId) ~= 'string' then return end
	deleteSpawnedBoard(msg.boardId)
end)

CreateThread(function()
	Wait(1000)
	loadBoards()
end)

RegisterCommand('tablon_permisos', function()
	local resp = lib.callback.await('radahn_tablon:admin_getPanelState', false)
	if not resp or not resp.ok or resp.isAdmin ~= true or resp.role ~= 'admin' then
		dump('admin_getPanelState failed', resp)
		if lib and lib.notify then
			lib.notify({ type = 'error', description = (resp and resp.error) or 'Sin permisos' })
		end
		return
	end
	setAdminUI(true, resp)
end, false)



AddEventHandler('onResourceStop', function(res)
	if res ~= RESOURCE then return end
	pcall(function()
		if exports.radahn_textui and exports.radahn_textui.HideRadahnTextUI then
			exports.radahn_textui:HideRadahnTextUI()
		end
	end)
	local keys = {}
	for boardId, _ in pairs(spawnedBoards) do
		keys[#keys + 1] = boardId
	end
	for i = 1, #keys do
		deleteSpawnedBoard(keys[i])
	end
	SetNuiFocus(false, false)
end)
