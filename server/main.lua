--[[
radahn_tablon
Copyright (c) 2025 Radahan. All rights reserved.
Licensed under the Radahan Personal Use License. See LICENSE.
You may use/modify on your server, but you may NOT redistribute/sell/transfer.
]]

---@diagnostic disable: undefined-global

local RESOURCE = GetCurrentResourceName()

local TABLE_BOARDS = 'radahn_tablon_boards'
local TABLE_ADS = 'radahn_tablon_ads'
local TABLE_PERMS = 'radahn_tablon_permissions'

local ESX = rawget(_G, 'ESX')
if not ESX then
	pcall(function()
		ESX = exports['es_extended']:getSharedObject()
	end)
end

-- Cache server-side
-- BoardsCache[boardId] = { id, label, data }
-- AdsCache[boardId][slotIndex] = ad
local BoardsCache = {}
local AdsCache = {}

-- PermissionsCache[identifierLower] = 'allowed' | 'vip' | 'denied'
local PermissionsCache = {}

local function ensureAdsBoard(boardId)
	AdsCache[boardId] = AdsCache[boardId] or {}
	return AdsCache[boardId]
end

local function dump(label, data)
	print(('^2[%s]^7 %s'):format(RESOURCE, label))
	if data ~= nil then
		local ok, encoded = pcall(function() return json.encode(data) end)
		if ok then print(encoded) end
	end
end

local function decodeJsonMaybe(value, fallback)
	if value == nil then return fallback end
	if type(value) == 'table' then return value end
	if type(value) ~= 'string' then return fallback end
	local ok, decoded = pcall(function() return json.decode(value) end)
	if ok and type(decoded) == 'table' then return decoded end
	return fallback
end

local function bootstrapBoardsIfEmpty()
	if type(Config) ~= 'table' or type(Config.Boards) ~= 'table' then return end
	local rows = MySQL.query.await(('SELECT `id` FROM `%s` LIMIT 1'):format(TABLE_BOARDS), {})
	if type(rows) == 'table' and #rows > 0 then return end

	local inserts = {}
	for id, b in pairs(Config.Boards) do
		if type(id) == 'string' and id ~= '' then
			local label = (type(b) == 'table' and b.label) or id
			inserts[#inserts + 1] = {
				id,
				tostring(label or id),
				json.encode(b.data or {})
			}
		end
	end

	if #inserts == 0 then return end

	local values = {}
	local params = {}
	for _, v in ipairs(inserts) do
		values[#values + 1] = '(?, ?, ?)' 
		params[#params + 1] = v[1]
		params[#params + 1] = v[2]
		params[#params + 1] = v[3]
	end

	MySQL.update.await(
		('INSERT INTO `%s` (`id`,`label`,`data`) VALUES %s'):format(TABLE_BOARDS, table.concat(values, ',')),
		params
	)
	dump('bootstrapBoards', { count = #inserts })
end

local function loadBoardsFromDb()
	BoardsCache = {}
	local rows = MySQL.query.await(('SELECT `id`,`label`,`data` FROM `%s`'):format(TABLE_BOARDS), {})
	for _, r in ipairs(rows or {}) do
		local id = r.id
		if type(id) == 'string' and id ~= '' then
			BoardsCache[id] = {
				id = id,
				label = tostring(r.label or ''),
				data = decodeJsonMaybe(r.data, {})
			}
		end
	end
	dump('loadBoards', { count = (rows and #rows) or 0 })
end

local function loadAdsFromDb()
	AdsCache = {}
	local expiryDays = tonumber(Config and Config.ExpireAdsAfterDays) or 0
	if expiryDays ~= expiryDays then expiryDays = 0 end
	expiryDays = math.floor(expiryDays)
	if expiryDays < 0 then expiryDays = 0 end
	local cutoff = nil
	if expiryDays > 0 and os.time then
		cutoff = (os.time() or 0) - (expiryDays * 86400)
	end

	local sql = ('SELECT `board_id`,`slot_index`,`owner_src`,`author`,`created_at`,`tags`,`image_url`,`content_model` FROM `%s`'):format(TABLE_ADS)
	local params = {}
	if cutoff ~= nil and cutoff > 0 then
		-- Mantiene compatibilidad con registros antiguos (created_at=0)
		sql = sql .. ' WHERE `created_at`=0 OR `created_at`>=?'
		params = { cutoff }
	end

	local rows = MySQL.query.await(sql, params)
	for _, r in ipairs(rows or {}) do
		local boardId = r.board_id
		local index = tonumber(r.slot_index)
		if type(boardId) == 'string' and boardId ~= '' and index ~= nil then
			index = math.floor(index)
			local createdAt = tonumber(r.created_at) or 0
			if cutoff ~= nil and cutoff > 0 and createdAt > 0 and createdAt < cutoff then
				-- Safety: no cargar anuncios caducados
				goto continue
			end
			ensureAdsBoard(boardId)[index] = {
				id = boardId .. ':' .. tostring(index) .. ':' .. tostring(r.created_at or 0),
				ownerSrc = tonumber(r.owner_src) or 0,
				boardId = boardId,
				index = index,
				author = tostring(r.author or ''),
				createdAt = createdAt,
				tags = decodeJsonMaybe(r.tags, {}),
				imageUrl = (r.image_url ~= nil and tostring(r.image_url) ~= '') and tostring(r.image_url) or nil,
				contentModel = decodeJsonMaybe(r.content_model, { v = 1, blocks = {} })
			}
		end
		::continue::
	end
	dump('loadAds', { count = (rows and #rows) or 0 })
end

local function getAdsExpiryCutoff()
	local expiryDays = tonumber(Config and Config.ExpireAdsAfterDays) or 0
	if expiryDays ~= expiryDays then expiryDays = 0 end
	expiryDays = math.floor(expiryDays)
	if expiryDays <= 0 then return nil end
	if not os.time then return nil end
	local now = os.time() or 0
	if now <= 0 then return nil end
	return now - (expiryDays * 86400)
end

local function purgeExpiredAdsFromCache(boardId)
	local cutoff = getAdsExpiryCutoff()
	if cutoff == nil or cutoff <= 0 then return 0 end
	local board = AdsCache and AdsCache[boardId]
	if type(board) ~= 'table' then return 0 end
	local removed = 0
	for index, ad in pairs(board) do
		if type(ad) == 'table' then
			local createdAt = tonumber(ad.createdAt) or 0
			if createdAt > 0 and createdAt < cutoff then
				board[index] = nil
				removed = removed + 1
			end
		end
	end
	return removed
end

local function cleanupExpiredAds()
	local cutoff = getAdsExpiryCutoff()
	if cutoff == nil or cutoff <= 0 then return { ok = true, deleted = 0 } end

	local rows = MySQL.query.await(
		('SELECT `board_id`,`slot_index` FROM `%s` WHERE `created_at` > 0 AND `created_at` < ?'):format(TABLE_ADS),
		{ cutoff }
	)
	if type(rows) ~= 'table' or #rows == 0 then
		return { ok = true, deleted = 0 }
	end

	MySQL.update.await(
		('DELETE FROM `%s` WHERE `created_at` > 0 AND `created_at` < ?'):format(TABLE_ADS),
		{ cutoff }
	)

	for _, r in ipairs(rows) do
		local boardId = r.board_id
		local index = tonumber(r.slot_index)
		if type(boardId) == 'string' and boardId ~= '' and index ~= nil then
			index = math.floor(index)
			local board = AdsCache and AdsCache[boardId]
			if type(board) == 'table' then
				board[index] = nil
			end
			TriggerClientEvent('radahn_tablon:slotUpdate', -1, {
				boardId = boardId,
				index = index,
				delete = true
			})
		end
	end

	dump('cleanupExpiredAds', { deleted = #rows, cutoff = cutoff })
	return { ok = true, deleted = #rows }
end

local function loadPermissionsFromDb()
	local function cachePermission(identifier, permission)
		if type(identifier) ~= 'string' or identifier == '' then return end
		local key = identifier:lower()
		PermissionsCache[key] = permission
		local stripped = identifier:match('^char%d+:(.+)$')
		if stripped and stripped ~= '' then
			PermissionsCache[stripped:lower()] = permission
		end
	end

	PermissionsCache = {}
	local rows = MySQL.query.await(('SELECT `identifier`,`permission` FROM `%s`'):format(TABLE_PERMS), {})
	for _, r in ipairs(rows or {}) do
		local identifier = r.identifier
		if type(identifier) == 'string' and identifier ~= '' then
			local p = tostring(r.permission or 'allowed'):lower()
			if p ~= 'allowed' and p ~= 'vip' and p ~= 'denied' then p = 'allowed' end
			cachePermission(identifier, p)
		end
	end
	dump('loadPermissions', { count = (rows and #rows) or 0 })
end

local function isAdsBoardEmpty(boardId)
	local boardAds = AdsCache and AdsCache[boardId]
	if type(boardAds) ~= 'table' then return true end
	for _, _ in pairs(boardAds) do
		return false
	end
	return true
end

local function cleanupPlaceholderBoards()
	-- Limpieza automática de placeholders antiguos (si existen sin ubicación).
	for _, boardId in ipairs({ 'police', 'hospital' }) do
		local b = BoardsCache and BoardsCache[boardId]
		if b then
			local hasCoords = type(b.data) == 'table' and type(b.data.coords) == 'table'
			if not hasCoords and isAdsBoardEmpty(boardId) then
				MySQL.update.await(('DELETE FROM `%s` WHERE `id`=?'):format(TABLE_BOARDS), { boardId })
				BoardsCache[boardId] = nil
				AdsCache[boardId] = nil
				dump('cleanupPlaceholderBoard', { boardId = boardId })
			end
		end
	end
end

local function loadAllCache()
	-- Espera a que oxmysql esté listo (simple retry)
	for i = 1, 20 do
		if MySQL and MySQL.query and MySQL.query.await then break end
		Wait(250)
	end
	if not (MySQL and MySQL.query and MySQL.query.await) then
		dump('ERROR', 'MySQL no disponible (oxmysql)')
		return
	end

	bootstrapBoardsIfEmpty()
	loadBoardsFromDb()
	loadAdsFromDb()
	loadPermissionsFromDb()
	cleanupPlaceholderBoards()
end

local function getIdentifier(source)
	if not ESX or not ESX.GetPlayerFromId then return nil end
	local xPlayer = ESX.GetPlayerFromId(source)
	if not xPlayer then return nil end
	local identifier = xPlayer.identifier
	if type(identifier) ~= 'string' or identifier == '' then return nil end
	return identifier
end

local function getPlayerJobName(source)
	if not ESX or not ESX.GetPlayerFromId then return nil end
	local xPlayer = ESX.GetPlayerFromId(source)
	if not xPlayer then return nil end
	-- ESX suele exponer xPlayer.job.name, pero mantenemos fallback.
	local job = xPlayer.job
	if type(job) == 'table' and type(job.name) == 'string' then return job.name end
	if xPlayer.getJob then
		local j = xPlayer.getJob()
		if type(j) == 'table' and type(j.name) == 'string' then return j.name end
	end
	return nil
end

local function sanitizeLogoFile(file)
	if type(file) ~= 'string' then return nil end
	file = file:gsub('[\r\n\t]', ''):gsub('%s+', '')
	if file == '' then return nil end
	if file:find('\\', 1, true) or file:find('/', 1, true) then return nil end
	if file:find('..', 1, true) then return nil end
	if #file > 96 then return nil end
	local lower = file:lower()
	if not (lower:match('%.png$') or lower:match('%.jpe?g$') or lower:match('%.webp$') or lower:match('%.svg$')) then
		return nil
	end
	return file
end

local function buildJobRestrictionsList()
	local out = {}
	local seen = {}

	-- Siempre incluir "all"
	out[#out + 1] = { job = 'all', label = 'Todos', logoFile = '' }
	seen['all'] = true

	local list = (type(Config) == 'table' and type(Config.JobRestrictions) == 'table') and Config.JobRestrictions or {}
	for _, item in ipairs(list) do
		if type(item) == 'table' then
			local job = tostring(item.job or ''):lower():gsub('%s+', '')
			if job ~= '' and #job <= 48 and job:match('^[a-z0-9_%-]+$') and not seen[job] then
				seen[job] = true
				local label = (type(item.label) == 'string' and item.label ~= '') and item.label or job
				if #label > 48 then label = label:sub(1, 48) end
				local logoFile = sanitizeLogoFile(item.logoFile) or ''
				out[#out + 1] = { job = job, label = label, logoFile = logoFile }
			end
		end
	end

	return out
end

local function getJobLogoFile(jobName)
	jobName = tostring(jobName or ''):lower():gsub('%s+', '')
	if jobName == '' or jobName == 'all' then return nil end
	for _, it in ipairs(buildJobRestrictionsList()) do
		if it.job == jobName then
			local lf = sanitizeLogoFile(it.logoFile)
			if lf and lf ~= '' then return lf end
			return nil
		end
	end
	return nil
end

local function getPermissionByIdentifier(identifier)
	if type(identifier) ~= 'string' or identifier == '' then return 'allowed' end

	-- En algunos ESX/multichar el identifier puede venir como "char1:license:...".
	-- El panel puede estar guardando permiso para "license:..." o para "char1:...".
	-- Para que sea realmente "global", probamos ambas variantes.
	local keys = { identifier:lower() }
	local stripped = identifier:match('^char%d+:(.+)$')
	if stripped and stripped ~= '' then
		keys[#keys + 1] = stripped:lower()
	end

	for i = 1, #keys do
		local p = PermissionsCache[keys[i]]
		if p == 'vip' or p == 'denied' or p == 'allowed' then
			return p
		end
	end

	return 'allowed'
end

-- Devuelve nil si NO hay registro explícito en PermissionsCache.
-- El VIP se gestiona ingame (panel admin) y se guarda en BD.
local function getPermissionByIdentifierRaw(identifier)
	if type(identifier) ~= 'string' or identifier == '' then return nil end
	local keys = { identifier:lower() }
	local stripped = identifier:match('^char%d+:(.+)$')
	if stripped and stripped ~= '' then
		keys[#keys + 1] = stripped:lower()
	end
	for i = 1, #keys do
		local p = PermissionsCache[keys[i]]
		if p == 'vip' or p == 'denied' or p == 'allowed' then
			return p
		end
	end
	return nil
end

local function getPermission(source)
	local identifier = getIdentifier(source)
	if not identifier then return 'allowed' end
	return getPermissionByIdentifier(identifier)
end

local function getPermissionRaw(source)
	local identifier = getIdentifier(source)
	if not identifier then return nil end
	return getPermissionByIdentifierRaw(identifier)
end

local function isDenied(source)
	return getPermission(source) == 'denied'
end

local function getGroup(source)
	if not ESX or not ESX.GetPlayerFromId then return 'user' end
	local xPlayer = ESX.GetPlayerFromId(source)
	if not xPlayer then return 'user' end
	return (xPlayer.getGroup and xPlayer.getGroup()) or 'user'
end

local function isAdmin(source)
	local group = getGroup(source)
	return group == 'admin' or group == 'superadmin'
end

local function getRole(source)
	-- Denegado: solo puede VER
	if isDenied(source) then return 'denied' end

	-- VIP se decide por BD (panel admin)
	local permRaw = getPermissionRaw(source)
	if permRaw == 'vip' then return 'vip' end
	if permRaw == 'allowed' then return 'user' end
	return 'user'
end

local function canUseImages(source)
	if Config.AllowImagesForAll then return true end

	-- VIP se decide por BD (panel admin)
	local permRaw = getPermissionRaw(source)
	if permRaw ~= nil then
		return permRaw == 'vip'
	end
	return false
end

local function normalizeTag(tag)
	if type(tag) ~= 'string' then return nil end
	tag = tag:lower():gsub('%s+', '')
	tag = tag:gsub('[^a-z0-9_%-]', '')
	if tag == '' then return nil end
	if #tag > (Config.Limits.MaxTagLen or 16) then
		tag = tag:sub(1, Config.Limits.MaxTagLen or 16)
	end
	return tag
end

local function sanitizeTags(tags)
	local out, seen = {}, {}
	if type(tags) ~= 'table' then return out end
	local maxTags = Config.Limits.MaxTags or 6
	for _, t in ipairs(tags) do
		local nt = normalizeTag(t)
		if nt and not seen[nt] then
			seen[nt] = true
			out[#out + 1] = nt
			if #out >= maxTags then break end
		end
	end
	return out
end

local function isValidHttpUrl(url)
	if type(url) ~= 'string' then return false end
	if #url == 0 then return false end
	if #url > (Config.Limits.MaxImageUrlLen or 300) then return false end
	url = url:lower()
	if url:find('^https?://') then return true end
	-- permitimos rutas internas /gen?... y /image?... del prototipo
	if url:sub(1, 1) == '/' then return true end
	return false
end

local function clampSize(sz)
	if sz == nil then return 1 end
	if type(sz) ~= 'number' then return 1 end
	if sz < 1 then return 1 end
	if sz > 3 then return 3 end
	return math.floor(sz)
end

local function sanitizeContentModel(model, allowImages)
	if type(model) ~= 'table' then
		return nil, 'contentModel inválido'
	end

	local blocks = model.blocks
	if blocks == nil then blocks = {} end
	if type(blocks) ~= 'table' then return nil, 'blocks inválido' end

	local out = { v = 1, blocks = {} }
	local maxBlocks = Config.Limits.MaxBlocks or 24
	local maxRuns = Config.Limits.MaxRunsPerBlock or 60
	local maxTextLen = Config.Limits.MaxTextLen or 1500

	local totalLen = 0
	for bi = 1, math.min(#blocks, maxBlocks) do
		local b = blocks[bi]
		if type(b) == 'table' then
			local runs = b.runs
			if type(runs) == 'table' then
				local outRuns = {}
				for ri = 1, math.min(#runs, maxRuns) do
					local r = runs[ri]
					if type(r) == 'table' then
						local text = r.text
						if type(text) ~= 'string' then text = '' end
						-- hard limit
						if #text > 300 then text = text:sub(1, 300) end
						totalLen = totalLen + #text
						if totalLen > maxTextLen then
							break
						end

						local run = {
							text = text,
							b = r.b == true,
							i = r.i == true,
							sz = clampSize(r.sz),
							a = (r.a == 'center' or r.a == 'left' or r.a == 'right') and r.a or nil
						}
						outRuns[#outRuns + 1] = run
					end
				end
				out.blocks[#out.blocks + 1] = { runs = outRuns }
			end
		end
		if totalLen > maxTextLen then break end
	end

	-- Imágenes se validan aparte (en payload)
	return out, nil
end

local function boardExists(boardId)
	return type(BoardsCache) == 'table' and BoardsCache[boardId] ~= nil
end

local function getBoard(boardId)
	return BoardsCache[boardId]
end

local function buildStateResponse(source, boardId)
	-- Limpia expirados del cache para que no vuelvan a mostrarse.
	purgeExpiredAdsFromCache(boardId)

	-- Importante: no devolver la tabla de ads con índices numéricos tal cual.
	-- Al serializar (msgpack/json) puede convertirse en array y re-indexarse,
	-- moviendo anuncios de slot (ej: el del medio termina a la izquierda).
	-- Devolvemos un objeto con keys string para preservar exactamente slot_index.
	local function buildAdsIndexObject(bId)
		local out = {}
		local boardAds = ensureAdsBoard(bId)
		for idx, ad in pairs(boardAds) do
			if idx ~= nil and ad ~= nil then
				out[tostring(idx)] = ad
			end
		end
		return out
	end

	local ads = {}
	ads[boardId] = buildAdsIndexObject(boardId)
	return {
		ok = true,
		role = getRole(source),
		location = boardId,
		board = getBoard(boardId),
		ads = ads
	}
end

local function buildBoardsList()
	local out = {}
	for id, b in pairs(BoardsCache or {}) do
		out[#out + 1] = {
			id = id,
			label = b.label,
			data = b.data
		}
	end
	return out
end

local function buildPlayersList()
	local players = {}
	for _, srcStr in ipairs(GetPlayers()) do
		local src = tonumber(srcStr)
		if src then
			local identifier = getIdentifier(src)
			local name = GetPlayerName(src) or ('src:' .. tostring(src))
			local perm = identifier and getPermissionByIdentifier(identifier) or 'allowed'
			players[#players + 1] = {
				id = src,
				name = name,
				identifier = identifier,
				isOnline = true,
				permission = perm
			}
		end
	end
	return players
end

local function sanitizeBoardId(boardId)
	if type(boardId) ~= 'string' then return nil end
	boardId = boardId:lower():gsub('%s+', '')
	boardId = boardId:gsub('[^a-z0-9_%-]', '')
	if boardId == '' or #boardId > 64 then return nil end
	return boardId
end

local function sanitizeBoardLabel(label)
	if label ~= nil and type(label) ~= 'string' then label = nil end
	if label ~= nil and #label > 96 then label = label:sub(1, 96) end
	if label ~= nil and label:gsub('%s+', '') == '' then label = nil end
	return label
end

local function listLocalLogoFiles()
	local basePath = GetResourcePath(RESOURCE)
	if type(basePath) ~= 'string' or basePath == '' then return {} end
	local sep = package.config:sub(1, 1)
	local dirPath = basePath .. sep .. 'web' .. sep .. 'img' .. sep .. 'logos'

	local function isAllowedExt(filename)
		local lower = tostring(filename or ''):lower()
		return lower:match('%.png$') or lower:match('%.jpe?g$') or lower:match('%.webp$') or lower:match('%.svg$')
	end

	local function readLines(cmd)
		local ok, p = pcall(function() return io.popen(cmd, 'r') end)
		if not ok or not p then return nil end
		local lines = {}
		for line in p:lines() do
			lines[#lines + 1] = tostring(line or '')
		end
		pcall(function() p:close() end)
		return lines
	end

	local candidates = {}
	if sep == '\\' then
		-- Windows: prefer cmd /c (dir es built-in) y fallback PowerShell
		candidates[#candidates + 1] = ('cmd /c "dir /b /a-d "%s" 2>nul"'):format(dirPath)
		local safePath = dirPath:gsub('"', '')
		candidates[#candidates + 1] = ('powershell -NoProfile -Command "Get-ChildItem -LiteralPath \"%s\" -File -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Name"'):format(safePath)
	else
		-- Linux: sh -c + ls/find
		candidates[#candidates + 1] = ('sh -c "ls -1 \"%s\" 2>/dev/null"'):format(dirPath)
		candidates[#candidates + 1] = ('sh -c "find \"%s\" -maxdepth 1 -type f -printf %%%%f\\n 2>/dev/null"'):format(dirPath)
	end

	local out, seen = {}, {}
	for i = 1, #candidates do
		local lines = readLines(candidates[i])
		if lines and #lines > 0 then
			for _, line in ipairs(lines) do
				local f = tostring(line or ''):gsub('[\r\n]', '')
				if f ~= '' and not f:find('\\', 1, true) and not f:find('/', 1, true) and not f:find('..', 1, true) then
					if isAllowedExt(f) and not seen[f] then
						seen[f] = true
						out[#out + 1] = f
					end
				end
			end
			if #out > 0 then break end
		end
	end

	table.sort(out)
	return out
end

lib.callback.register('radahn_tablon:getState', function(source, boardId)
	boardId = (type(boardId) == 'string' and boardId) or 'police'
	if not boardExists(boardId) then
		return { ok = false, error = 'boardId inválido' }
	end
	return buildStateResponse(source, boardId)
end)

lib.callback.register('radahn_tablon:getBoards', function(source)
	return {
		ok = true,
		boards = buildBoardsList()
	}
end)

-- Admin panel state (fiel a nui_interface): boards + players
lib.callback.register('radahn_tablon:admin_getPanelState', function(source)
	if not isAdmin(source) then
		return { ok = false, error = 'Sin permisos' }
	end
	return {
		ok = true,
		role = 'admin',
		isAdmin = true,
		boards = buildBoardsList(),
		players = buildPlayersList(),
		jobRestrictions = buildJobRestrictionsList()
	}
end)

lib.callback.register('radahn_tablon:admin_listLogos', function(source)
	if not isAdmin(source) then
		return { ok = false, error = 'Sin permisos' }
	end

	local logos = {}
	local seen = {}
	if type(Config) == 'table' and type(Config.BoardLogos) == 'table' and #Config.BoardLogos > 0 then
		for _, item in ipairs(Config.BoardLogos) do
			if type(item) == 'table' then
				local file = sanitizeLogoFile(item.file)
				if file and not seen[file] then
					seen[file] = true
					local label = (type(item.label) == 'string' and item.label ~= '') and item.label or file
					if #label > 48 then label = label:sub(1, 48) end
					logos[#logos + 1] = { label = label, file = file }
				end
			end
		end
	else
		-- Fallback: escanea web/img/logos si no hay config.
		for _, f in ipairs(listLocalLogoFiles()) do
			local file = sanitizeLogoFile(f)
			if file and not seen[file] then
				seen[file] = true
				logos[#logos + 1] = { label = file, file = file }
			end
		end
	end

	-- Asegurar logos de jobs (aunque no estén en BoardLogos)
	for _, it in ipairs(buildJobRestrictionsList()) do
		local file = sanitizeLogoFile(it.logoFile)
		if file and not seen[file] then
			seen[file] = true
			local label = (type(it.label) == 'string' and it.label ~= '') and it.label or file
			logos[#logos + 1] = { label = label, file = file }
		end
	end

	return { ok = true, logos = logos }
end)

lib.callback.register('radahn_tablon:admin_createBoard', function(source, payload)
	if not isAdmin(source) then
		return { ok = false, error = 'Sin permisos' }
	end
	if type(payload) ~= 'table' then return { ok = false, error = 'payload inválido' } end
	local name = payload.name
	local prop = payload.prop
	if type(name) ~= 'string' or name:gsub('%s+', '') == '' then
		return { ok = false, error = 'Nombre inválido' }
	end
	if type(prop) ~= 'string' then prop = '' end
	if #prop > 64 then prop = prop:sub(1, 64) end

	local boardId = sanitizeBoardId(payload.boardId or name)
	if not boardId then
		return { ok = false, error = 'boardId inválido' }
	end
	if BoardsCache[boardId] ~= nil then
		return { ok = false, error = 'Ese tablón ya existe' }
	end

	local label = sanitizeBoardLabel(payload.label or name) or boardId
	local restrictJob = payload.restrictJob
	if type(restrictJob) ~= 'string' then restrictJob = 'all' end
	restrictJob = restrictJob:lower():gsub('%s+', '')
	if restrictJob == '' then restrictJob = 'all' end
	-- Validar contra lista de config (si no existe, forzar all)
	local okJob = false
	for _, it in ipairs(buildJobRestrictionsList()) do
		if it.job == restrictJob then okJob = true break end
	end
	if not okJob then restrictJob = 'all' end

	local logoFile = payload.logoFile
	if type(logoFile) ~= 'string' then logoFile = '' end
	logoFile = logoFile:gsub('[\r\n\t]', ''):gsub('%s+', '')
	-- solo nombre de archivo (sin rutas)
	if logoFile:find('\\', 1, true) or logoFile:find('/', 1, true) then logoFile = '' end
	if logoFile:find('..', 1, true) then logoFile = '' end
	if #logoFile > 96 then logoFile = '' end
	local lower = logoFile:lower()
	if logoFile ~= '' and not (lower:match('%.png$') or lower:match('%.jpe?g$') or lower:match('%.webp$') or lower:match('%.svg$')) then
		logoFile = ''
	end
	if logoFile == '' then logoFile = nil end

	-- Si el tablón está restringido a un job, aplicar su logo automáticamente
	if restrictJob ~= 'all' then
		local jobLogo = getJobLogoFile(restrictJob)
		if jobLogo then
			logoFile = jobLogo
		end
	end

	local data = {
		model = (prop ~= '' and prop) or nil,
		logoFile = logoFile,
		restrictJob = restrictJob
	}

	MySQL.update.await(
		('INSERT INTO `%s` (`id`,`label`,`data`) VALUES (?,?,?)'):format(TABLE_BOARDS),
		{ boardId, label, json.encode(data) }
	)

	BoardsCache[boardId] = { id = boardId, label = label, data = data }
	ensureAdsBoard(boardId)

	TriggerClientEvent('radahn_tablon:boardUpdate', -1, { board = BoardsCache[boardId] })
	return { ok = true, board = BoardsCache[boardId], boards = buildBoardsList() }
end)

lib.callback.register('radahn_tablon:admin_deleteBoard', function(source, payload)
	if not isAdmin(source) then
		return { ok = false, error = 'Sin permisos' }
	end
	if type(payload) ~= 'table' then return { ok = false, error = 'payload inválido' } end
	local boardId = sanitizeBoardId(payload.boardId)
	if not boardId or BoardsCache[boardId] == nil then
		return { ok = false, error = 'boardId inválido' }
	end

	MySQL.update.await(('DELETE FROM `%s` WHERE `id`=?'):format(TABLE_BOARDS), { boardId })
	BoardsCache[boardId] = nil
	AdsCache[boardId] = nil

	TriggerClientEvent('radahn_tablon:boardDelete', -1, { boardId = boardId })
	return { ok = true, boards = buildBoardsList() }
end)

lib.callback.register('radahn_tablon:setBoardPlacement', function(source, payload)
	if not isAdmin(source) then
		return { ok = false, error = 'Sin permisos' }
	end
	if type(payload) ~= 'table' then return { ok = false, error = 'payload inválido' } end

	local boardId = payload.boardId
	if type(boardId) ~= 'string' or boardId == '' or #boardId > 64 then
		return { ok = false, error = 'boardId inválido' }
	end
	boardId = boardId:lower():gsub('%s+', '')
	boardId = boardId:gsub('[^a-z0-9_%-]', '')
	if boardId == '' then
		return { ok = false, error = 'boardId inválido' }
	end

	local label = payload.label
	if label ~= nil and type(label) ~= 'string' then label = nil end
	if label ~= nil and #label > 96 then label = label:sub(1, 96) end

	local data = payload.data
	if type(data) ~= 'table' then
		return { ok = false, error = 'data inválido' }
	end

	local coords = data.coords
	if type(coords) ~= 'table' then return { ok = false, error = 'coords inválido' } end
	local x, y, z = tonumber(coords.x), tonumber(coords.y), tonumber(coords.z)
	if not x or not y or not z then return { ok = false, error = 'coords inválido' } end

	local heading = tonumber(data.heading) or 0.0
	if heading ~= heading then heading = 0.0 end
	if heading < 0.0 then heading = heading % 360.0 end
	if heading > 360.0 then heading = heading % 360.0 end

	local model = data.model
	if model ~= nil and type(model) ~= 'string' then model = nil end
	if model ~= nil and #model > 64 then model = model:sub(1, 64) end
	if model == '' then model = nil end

	local existing = BoardsCache[boardId]
	local finalLabel = label or (existing and existing.label) or boardId
	local finalData = {}
	if existing and type(existing.data) == 'table' then
		for k, v in pairs(existing.data) do
			finalData[k] = v
		end
	end
	finalData.coords = { x = x, y = y, z = z }
	finalData.heading = heading
	finalData.model = model

	-- DB upsert (asegura existencia del board para FK)
	MySQL.update.await(
		('INSERT INTO `%s` (`id`,`label`,`data`) VALUES (?,?,?) ON DUPLICATE KEY UPDATE `label`=VALUES(`label`),`data`=VALUES(`data`)'):format(TABLE_BOARDS),
		{ boardId, finalLabel, json.encode(finalData) }
	)

	BoardsCache[boardId] = { id = boardId, label = finalLabel, data = finalData }
	ensureAdsBoard(boardId)

	TriggerClientEvent('radahn_tablon:boardUpdate', -1, {
		board = BoardsCache[boardId]
	})

	dump('setBoardPlacement', { src = source, boardId = boardId })
	return { ok = true, board = BoardsCache[boardId] }
end)

lib.callback.register('radahn_tablon:publish', function(source, payload)
	if isDenied(source) then
		return { ok = false, error = 'No tienes permisos para publicar' }
	end
	if type(payload) ~= 'table' then return { ok = false, error = 'payload inválido' } end
	local boardId = payload.boardId
	if type(boardId) ~= 'string' or not boardExists(boardId) then
		return { ok = false, error = 'boardId inválido' }
	end

	local index = tonumber(payload.index)
	if not index then return { ok = false, error = 'index inválido' } end
	index = math.floor(index)
	local maxIndex = (Config.MaxPages * Config.PageSize) - 1
	if index < 0 or index > maxIndex then
		return { ok = false, error = 'index fuera de rango' }
	end

	-- Restricción por job (si aplica)
	local board = BoardsCache and BoardsCache[boardId]
	local rj = (board and type(board.data) == 'table' and board.data.restrictJob) or 'all'
	if type(rj) ~= 'string' or rj == '' then rj = 'all' end
	rj = rj:lower():gsub('%s+', '')
	if rj ~= 'all' then
		local jobName = getPlayerJobName(source)
		if not jobName or jobName:lower() ~= rj then
			return { ok = false, error = 'No puedes publicar en este tablón' }
		end
	end

	local allowImages = canUseImages(source)
	local imageUrl = payload.imageUrl
	if imageUrl ~= nil and imageUrl ~= '' then
		if not allowImages then
			return { ok = false, error = 'No eres VIP para imágenes' }
		end
		local maxLen = (Config and Config.Limits and tonumber(Config.Limits.MaxImageUrlLen)) or 1000
		if maxLen ~= maxLen then maxLen = 1000 end
		maxLen = math.floor(maxLen)
		if maxLen < 64 then maxLen = 64 end
		if #tostring(imageUrl) > maxLen then
			return { ok = false, error = ('URL de imagen demasiado larga (máx %d)'):format(maxLen) }
		end
		if not isValidHttpUrl(imageUrl) then
			return { ok = false, error = 'URL de imagen inválida' }
		end
	else
		imageUrl = nil
	end

	local contentModel, err = sanitizeContentModel(payload.contentModel, allowImages)
	if not contentModel then
		return { ok = false, error = err or 'Contenido inválido' }
	end

	local tags = sanitizeTags(payload.tags)

	local xPlayer = ESX and ESX.GetPlayerFromId and ESX.GetPlayerFromId(source) or nil
	local author = (xPlayer and xPlayer.getName and xPlayer.getName()) or ('src:' .. tostring(source))

	local ad = {
		id = boardId .. ':' .. tostring(index) .. ':' .. tostring(GetGameTimer()),
		ownerSrc = source,
		boardId = boardId,
		index = index,
		author = author,
		createdAt = os.time and os.time() or 0,
		tags = tags,
		imageUrl = imageUrl,
		contentModel = contentModel
	}

	-- Cache first
	ensureAdsBoard(boardId)[index] = ad

	-- DB upsert (si falla, rollback cache)
	local ok, err = pcall(function()
		MySQL.update.await(
			('INSERT INTO `%s` (`board_id`,`slot_index`,`owner_src`,`author`,`created_at`,`tags`,`image_url`,`content_model`) VALUES (?,?,?,?,?,?,?,?) '
				.. 'ON DUPLICATE KEY UPDATE `owner_src`=VALUES(`owner_src`),`author`=VALUES(`author`),`created_at`=VALUES(`created_at`),`tags`=VALUES(`tags`),`image_url`=VALUES(`image_url`),`content_model`=VALUES(`content_model`)'
			):format(TABLE_ADS),
			{
				boardId,
				index,
				source,
				author,
				ad.createdAt,
				json.encode(tags),
				imageUrl,
				json.encode(contentModel)
			}
		)
	end)
	if not ok then
		ensureAdsBoard(boardId)[index] = nil
		dump('publish_db_error', { src = source, boardId = boardId, index = index, err = tostring(err) })
		return { ok = false, error = 'Error al guardar el anuncio (DB)' }
	end

	-- Broadcast delta
	TriggerClientEvent('radahn_tablon:slotUpdate', -1, {
		boardId = boardId,
		index = index,
		ad = ad
	})

	dump('publish', { src = source, boardId = boardId, index = index })
	return { ok = true, ad = ad }
end)

lib.callback.register('radahn_tablon:delete', function(source, payload)
	if isDenied(source) then
		return { ok = false, error = 'No tienes permisos para borrar' }
	end
	if type(payload) ~= 'table' then return { ok = false, error = 'payload inválido' } end
	local boardId = payload.boardId
	if type(boardId) ~= 'string' or not boardExists(boardId) then
		return { ok = false, error = 'boardId inválido' }
	end
	local index = tonumber(payload.index)
	if not index then return { ok = false, error = 'index inválido' } end
	index = math.floor(index)

	local board = ensureAdsBoard(boardId)
	local existing = board[index]
	if existing ~= nil then
		if type(existing) == 'table' then
			local owner = tonumber(existing.ownerSrc)
			if owner ~= source and not isAdmin(source) then
				return { ok = false, error = 'No puedes borrar esta nota' }
			end
		end
	end

	board[index] = nil
	MySQL.update.await(
		('DELETE FROM `%s` WHERE `board_id`=? AND `slot_index`=?'):format(TABLE_ADS),
		{ boardId, index }
	)

	TriggerClientEvent('radahn_tablon:slotUpdate', -1, {
		boardId = boardId,
		index = index,
		delete = true
	})

	dump('delete', { src = source, boardId = boardId, index = index })
	return { ok = true }
end)

-- Admin panel: listar jugadores online y su permiso
lib.callback.register('radahn_tablon:admin_getPermissionsState', function(source)
	if not isAdmin(source) then
		return { ok = false, error = 'Sin permisos' }
	end
	return { ok = true, players = buildPlayersList() }
end)

lib.callback.register('radahn_tablon:admin_setPermission', function(source, payload)
	if not isAdmin(source) then
		return { ok = false, error = 'Sin permisos' }
	end
	if type(payload) ~= 'table' then return { ok = false, error = 'payload inválido' } end
	local identifier = payload.identifier
	if type(identifier) ~= 'string' or identifier == '' or #identifier > 64 then
		return { ok = false, error = 'identifier inválido' }
	end
	local permission = tostring(payload.permission or 'allowed'):lower()
	if permission ~= 'allowed' and permission ~= 'vip' and permission ~= 'denied' then
		return { ok = false, error = 'permiso inválido' }
	end

	MySQL.update.await(
		('INSERT INTO `%s` (`identifier`,`permission`) VALUES (?,?) ON DUPLICATE KEY UPDATE `permission`=VALUES(`permission`)'):format(TABLE_PERMS),
		{ identifier, permission }
	)
	PermissionsCache[identifier:lower()] = permission
	local stripped = identifier:match('^char%d+:(.+)$')
	if stripped and stripped ~= '' then
		PermissionsCache[stripped:lower()] = permission
	end

	return { ok = true }
end)

CreateThread(function()
	loadAllCache()
	-- Borra expirados al iniciar
	pcall(function()
		cleanupExpiredAds()
	end)

	while true do
		local minutes = tonumber(Config and Config.ExpireCleanupIntervalMinutes) or 60
		if minutes ~= minutes then minutes = 60 end
		minutes = math.floor(minutes)
		if minutes < 1 then minutes = 1 end
		Wait(minutes * 60 * 1000)
		pcall(function()
			cleanupExpiredAds()
		end)
	end
end)

