<?php
// Copy this file to config.php IN THIS FOLDER, outside public_html.
// Fill values privately in Hostinger File Manager. Never upload config.php to GitHub.
return [
    'public_origin' => 'https://YOUR-FAMILY-SITE.hostingersite.com',
    'db_host' => 'localhost',
    'db_port' => 3306,
    'db_name' => 'YOUR_FULL_DATABASE_NAME',
    'db_user' => 'YOUR_FULL_DATABASE_USERNAME',
    'db_password' => 'YOUR_DATABASE_PASSWORD',
    'access_password' => 'YOUR_PRIVATE_APP_PASSWORD',
    // Only when the GitHub repo is private: a fine-grained token, this repo only, Contents: Read-only (github_pat_…).
    // Leave it empty while the repo is public. Used by Cập nhật một chạm, sent only to api.github.com.
    'github_token' => '',
];
