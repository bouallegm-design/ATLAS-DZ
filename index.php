<?php
declare(strict_types=1);

// Front controller : sert les assets statiques ou la page principale.
$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';

// Determiner le chemin de base du projet. Le calcul repose sur le document root
// lorsqu'il est disponible, afin de fonctionner aussi avec le serveur PHP integre.
$projectRoot = realpath(__DIR__);
$documentRoot = realpath($_SERVER['DOCUMENT_ROOT'] ?? '');
$basePath = '';
if ($projectRoot !== false && $documentRoot !== false) {
    $relativeRoot = str_replace('\\', '/', substr($projectRoot, strlen($documentRoot)));
    $basePath = $relativeRoot === '/' ? '' : rtrim($relativeRoot, '/');
} else {
    $scriptName = str_replace('\\', '/', $_SERVER['SCRIPT_NAME'] ?? '/index.php');
    $basePath = str_replace('\\', '/', dirname($scriptName));
    if ($basePath === '.' || $basePath === '/') $basePath = '';
}
if ($basePath !== '' && ($path === $basePath || strpos($path, $basePath . '/') === 0)) {
    $path = substr($path, strlen($basePath));
}

// Extensions autorisees a servir directement depuis le systeme de fichiers.
$publicExtensions = ['js', 'css', 'json', 'xml', 'gpx', 'osm', 'kml', 'png', 'jpg', 'jpeg', 'svg', 'ico', 'webp', 'mvt', 'pbf', 'pmtiles', 'zip'];

// Resoudre le fichier demande.
$publicFile = $path === '/' || $path === '' ? false : realpath(__DIR__ . '/' . ltrim($path, '/'));
// Si c est un fichier statique connu, le servir directement.
if (
    $publicFile !== false
    && $projectRoot !== false
    && strpos($publicFile, $projectRoot . DIRECTORY_SEPARATOR) === 0
    && is_file($publicFile)
    && in_array(strtolower(pathinfo($publicFile, PATHINFO_EXTENSION)), $publicExtensions, true)
) {
    $mimeTypes = [
        'js' => 'application/javascript', 'css' => 'text/css', 'json' => 'application/json', 'xml' => 'application/xml', 'gpx' => 'application/gpx+xml', 'osm' => 'application/xml', 'kml' => 'application/vnd.google-earth.kml+xml',
        'png' => 'image/png', 'jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg', 'svg' => 'image/svg+xml',
        'ico' => 'image/x-icon', 'webp' => 'image/webp', 'mvt' => 'application/vnd.mapbox-vector-tile',
        'pbf' => 'application/x-protobuf', 'pmtiles' => 'application/vnd.pmtiles', 'zip' => 'application/zip',
    ];
    $extension = strtolower(pathinfo($publicFile, PATHINFO_EXTENSION));
    header('Content-Type: ' . ($mimeTypes[$extension] ?? 'application/octet-stream'));
    // Revalidation utile pendant le developpement sous XAMPP/PHP local.
    header('Cache-Control: no-cache, must-revalidate');
    readfile($publicFile);
    exit;
}

// Sinon, servir la page principale.
header('Content-Type: text/html; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');
// Permettre les imports ES modules depuis le meme origine
header("Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'");

$app = [
    'name' => 'ATLAS/DZ',
    'version' => '1.3.0',
    'engine' => 'Geo Engine maison',
    'baseHref' => ($basePath === '' ? '' : rtrim($basePath, '/')) . '/',
    'downloadsEnabled' => true,
];

require __DIR__ . '/app/views/map.php';
