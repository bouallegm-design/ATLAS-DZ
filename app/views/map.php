<?php
declare(strict_types=1);
if (!isset($app) || !is_array($app)) {
    http_response_code(500);
    exit('Application non initialisee.');
}
?>
<!doctype html>
<html lang="fr">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="description" content="Moteur geospatial autonome 2D/3D, surfaces PolyhedralSurface et TIN, telemetry de performance.">
    <base href="<?= htmlspecialchars($app['baseHref'] ?? '/', ENT_QUOTES, 'UTF-8') ?>">
    <title><?= htmlspecialchars($app['name'], ENT_QUOTES, 'UTF-8') ?> - Moteur geospatial</title>
    <link rel="stylesheet" href="assets/css/app.css?v=<?= (int) @filemtime(__DIR__ . '/../../assets/css/app.css') ?>">
</head>
<body>
<main class="app-shell">
    <aside class="side-panel">
        <div class="brand-block">
            <svg class="brand-mark" viewBox="0 0 32 32" aria-hidden="true"><path d="M5 24.5 10.5 6l6.2 7.8L22.1 5 27 26l-9.2-3.2L12 27Z" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="16.7" cy="13.8" r="2.2" fill="currentColor"/></svg>
            <div><p>Moteur geospatial</p><h1>ATLAS<span>/DZ</span></h1></div>
        </div>

        <section class="debug-panel" aria-labelledby="debug-title">
            <div class="debug-head">
                <div><span class="kicker">Telemetry / runtime</span><strong id="debug-title">Pipeline observé</strong></div>
                <span class="debug-live"><i id="debug-live-dot"></i><b id="debug-event-count">0 evt</b></span>
            </div>
            <div class="debug-steps">
                <div><span>BOOT</span><b id="debug-boot">—</b></div>
                <div><span>DECODE</span><b id="debug-decode">—</b></div>
                <div><span>PARSE</span><b id="debug-parse">—</b></div>
                <div><span>PROJECT</span><b id="debug-project">—</b></div>
                <div><span>INDEX</span><b id="debug-index">—</b></div>
                <div><span>RENDER</span><b id="debug-render">—</b></div>
                <div><span>FPS</span><b id="debug-fps">—</b></div>
                <div><span>HEAP</span><b id="debug-memory">—</b></div>
            </div>
            <div class="debug-stream" id="debug-stream" aria-live="polite"></div>
            <div class="debug-actions">
                <button id="save-log-button" class="debug-button">Enregistrer log IA</button>
                <button id="clear-log-button" class="debug-button ghost">Effacer session</button>
            </div>
        </section>

        <section class="layer-section" aria-labelledby="layers-title">
            <div class="section-heading"><span id="layers-title">Composition</span><b>07 couches</b></div>
            <button class="layer-toggle" data-layer="points" aria-pressed="true"><span>Points</span><i class="is-on"></i></button>
            <button class="layer-toggle" data-layer="lines" aria-pressed="true"><span>Lignes</span><i class="is-on"></i></button>
            <button class="layer-toggle" data-layer="surfaces" aria-pressed="true"><span>Surfaces 2D</span><i class="is-on"></i></button>
            <button class="layer-toggle" data-layer="collections" aria-pressed="true"><span>Collections</span><i class="is-on"></i></button>
            <button class="layer-toggle" data-layer="labels" aria-pressed="true"><span>Toponymes</span><i class="is-on"></i></button>
            <button class="layer-toggle" data-layer="cities" aria-pressed="true"><span>Villes</span><i class="is-on"></i></button>
            <button class="layer-toggle" data-layer="routes" aria-pressed="true"><span>Routes</span><i class="is-on"></i></button>
        </section>

        <section id="feature-inspector" class="feature-inspector" hidden aria-labelledby="inspector-title">
            <div class="section-heading"><span id="inspector-title">Element selectionne</span><b>TECHNIQUE</b></div>
            <dl>
                <div><dt>Nom</dt><dd id="inspector-name">Sans nom</dd></div>
                <div><dt>ID</dt><dd id="inspector-id">n/a</dd></div>
                <div><dt>Shape</dt><dd id="inspector-shape">-</dd></div>
                <div><dt>Geometry</dt><dd id="inspector-geometry">-</dd></div>
                <div><dt>Positions</dt><dd id="inspector-positions">0</dd></div>
                <div><dt>BBox monde</dt><dd id="inspector-bounds">-</dd></div>
                <div><dt>Analyses geodesiques</dt><dd id="inspector-analysis">-</dd></div>
                <div><dt>Properties</dt><dd id="inspector-properties">{}</dd></div>
            </dl>
        </section>

        <div class="source-line">
            <span id="status-dot" class="status-dot"></span>
            <div><b id="source-message">Initialisation du moteur</b><small id="source-details">Validation en cours</small></div>
        </div>

        <div class="side-actions">
            <input id="geojson-file" class="visually-hidden" type="file" accept=".json,.geojson,application/geo+json,application/json">
            <button id="import-button" class="import-button"><span id="import-label">Importer une source GeoJSON</span><span id="import-icon">+</span></button>
            <div class="import-progress" id="import-progress" hidden><i id="import-progress-bar"></i></div>
            <button id="fit-button" class="text-button">Recentrer la source</button>
        </div>
    </aside>

    <section class="map-column">
        <header class="topbar">
            <div class="top-zone"><span class="live-dot"></span><b>MOTEUR ACTIF</b></div>
            <div class="top-zone"><span>EPSG:3857</span></div>
            <div class="top-zone view-switch" role="group" aria-label="Mode de visualisation">
                <button data-view-mode="auto" class="is-active">AUTO</button><button data-view-mode="2d">2D</button><button data-view-mode="3d">3D</button>
            </div>
            <div class="top-zone top-right"><span id="backend-status">DETECTION</span><span id="geometry-status">2D</span></div>
        </header>

        <div id="map" class="map-stage">
            <canvas id="map-canvas" aria-label="Catalogue interactif de formes geospatiales"></canvas>
            <div class="map-caption"><span>01</span><div><b id="map-title">Geo Shapes</b><small id="map-subtitle">Longitude / latitude WGS 84</small></div></div>
            <div class="zoom-controls" aria-label="Controles de zoom">
                <button id="zoom-in" aria-label="Zoom avant">+</button><span id="zoom-value">0.00</span><button id="zoom-out" aria-label="Zoom arriere">-</button>
            </div>
            <div id="feature-readout" class="feature-readout" hidden>
                <button id="close-readout" aria-label="Fermer">x</button><span id="feature-rank">Entite</span><strong id="feature-name">Sans nom</strong><small id="feature-type">Geometry</small>
            </div>
            <div class="coordinate-bar">
                <span>LON <b id="cursor-lon">3.0500 deg</b></span><span>LAT <b id="cursor-lat">30.0000 deg</b></span><span id="coordinate-mode">WGS84 / 2D</span><i>Glisser · molette · rotation 3D</i>
            </div>
        </div>
    </section>
</main>
<script type="module" src="assets/js/app.js?v=<?= (int) @filemtime(__DIR__ . '/../../assets/js/app.js') ?>"></script>
</body>
</html>
