--[[
radahn_tablon
Copyright (c) 2025 Radahan. All rights reserved.
Licensed under the Radahan Personal Use License. See LICENSE.
You may use/modify on your server, but you may NOT redistribute/sell/transfer.
]]

Config = Config or {}

Config.PageSize = 5
Config.MaxPages = 15

-- Boards/zonas (más adelante aquí pondrás coords/prop para ox_target)
Config.Boards = {
	-- Sin placeholders por defecto.
	-- Crea y posiciona tablones desde el panel admin.
}

-- Permisos
-- VIP se gestiona ingame (panel admin) y se guarda en BD.
-- Si lo pones en true, cualquiera puede publicar imágenes.

-- Si lo pones en true, cualquiera puede publicar imágenes.
Config.AllowImagesForAll = false

-- Logos para nuevos tablones (panel admin)
-- Deben existir como archivos dentro de: web/img/logos/
-- Formatos: .png/.jpg/.jpeg/.webp/.svg
-- Puedes dejarlo vacío si no quieres logos.
Config.BoardLogos = {
	-- Ejemplo:
	{ label = 'LSPD', file = 'police.png' },
}

-- Restricción por job (ESX)
-- Esto sirve para que un tablón pueda limitar quién publica según su job.
-- El admin podrá elegir uno al crear el tablón:
-- - job = 'all'  => cualquiera puede publicar (excepto denegados)
-- - job = 'police' => solo players con ESX job.name == 'police'
-- logoFile debe existir dentro de: web/img/logos/
Config.JobRestrictions = {
	{ job = 'all', label = 'Todos', logoFile = '' },
	-- Ejemplos:
	{ job = 'police', label = 'LSPD', logoFile = 'police.png' },
	-- { job = 'ambulance', label = 'EMS', logoFile = 'ems.png' },
}

-- Límites anti-spam / anti-basura, no tocar.
Config.Limits = {
	MaxTags = 6,
	MaxTagLen = 16,
	MaxBlocks = 24,
	MaxRunsPerBlock = 60,
	MaxTextLen = 1500,
	MaxImageUrlLen = 1000,
}

-- Caducidad de anuncios
-- Si ExpireAdsAfterDays > 0, los anuncios se borrarán automáticamente al superar esos días.
-- 0 = desactivado
Config.ExpireAdsAfterDays = 0

-- Cada cuánto se ejecuta el borrado automático (minutos)
Config.ExpireCleanupIntervalMinutes = 60

