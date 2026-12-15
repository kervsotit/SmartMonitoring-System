<?php

return [
    'paths' => [
        'api/*',
        'login',
        'login/*',
        'sanctum/csrf-cookie',
    ],

    'allowed_methods' => ['*'],

    'allowed_origins' => array_values(array_filter(array_map(
        'trim',
        explode(',', (string) env(
            'CORS_ALLOWED_ORIGINS',
            'https://smartsales-teal.vercel.app,http://localhost:5173,http://127.0.0.1:5173',
        )),
    ))),

    'allowed_origins_patterns' => [],

    'allowed_headers' => ['*'],

    'exposed_headers' => [],

    'max_age' => 86400,

    // The SPA authenticates with a Bearer token and sends credentials: "omit".
    'supports_credentials' => false,
];
