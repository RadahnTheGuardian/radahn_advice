--[[
radahn_tablon
Copyright (c) 2025 Radahan. All rights reserved.
Licensed under the Radahan Personal Use License. See LICENSE.
You may use/modify on your server, but you may NOT redistribute/sell/transfer.
]]

fx_version 'cerulean'
game 'gta5'
lua54 'yes'
author 'Radahn'
description 'Radahn sitema de tablon'
version '1.0.0'

ui_page 'web/ui.html'

files {
    'web/ui.html',
    'web/styles.css',
    'web/tailwind.css',
    'web/script.js',
    'web/img/*.jpg',
    'web/img/*.jpeg',
    'web/img/logos/*.png',
    'web/img/logos/*.jpg',
    'web/img/logos/*.jpeg',
    'web/img/logos/*.webp',
    'web/img/logos/*.svg',
}

shared_scripts {
    '@es_extended/imports.lua',
    '@ox_lib/init.lua',
    'config.lua'
}

client_scripts {
    'client/main.lua',
}

server_scripts {
    '@oxmysql/lib/MySQL.lua',
    'server/main.lua',
}
