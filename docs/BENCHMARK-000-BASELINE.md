# BENCHMARK-000 — Baseline du moteur (P0-4 / P0-5)

> Version de référence : **`e6647fa`** (post P0-1 correctif re-typage, post P0-2 tests) · 2026-09-13 · Node v22.22.3
> Cette baseline est le point de départ des mesures de P1 (certification 1541 communes). Toute régression se mesure contre ces chiffres.

## 1. Méthode (reproductible)

```bash
node tools/baseline.mjs        # sortie lisible
node tools/baseline.mjs --json # sortie machine (archiver dans les rapports)
node --test                    # 54 tests, hors runtime
```

`tools/baseline.mjs` est **hors runtime** (jamais chargé par `index.php`, règle R8). Il mesure le pipeline complet sur le dataset de démarrage `data/shapes.js` : READ → DECODE → PARSE (GeoJSONSource safe/repair) → PROJECT+INDEX (ProjectedFeatureCache) → SEARCH (8 viewports Constantine à 8 échelles) + mémoire.

## 2. Résultats mesurés (baseline)

| Métrique | Valeur |
|---|---|
| Dataset | 7 features · 58 positions · 1 929 bytes bruts |
| READ | 0.04 ms |
| DECODE (re-serialisation + parse) | 0.03–0.04 ms |
| PARSE (validation + réparation + winding) | **1.5 ms** |
| PROJECT + INDEX | **1.1 ms** |
| SEARCH × 8 viewports | 0.23 ms (20 hits) |
| TOTAL pipeline | **≈ 3.5 ms** |
| Mémoire après pipeline | RSS 46.5 MB · heap 5 MB |

**Lecture** : sur le dataset de démarrage, le pipeline est négligeable. Les proportions (parse ≈ project+index) donneront l'ordre de grandeur attendu à P1 ; le goulot réel se jouera sur le dataset national (positions et mémoire dominent).

## 3. Matrice de compatibilité (P0-4)

### 3.1 Backends de rendu

| Backend | Rôle | État | Sélecteur AUTO |
|---|---|---|---|
| **WebGPU** | Rendu 3D (orbiteur) — WGSL, depth24plus, quantisation Int16/Uint32 | ✅ implémenté (`geo-engine/render/webgpu/`) | 1re priorité si `caps.webgpu` |
| **WebGL2** | Rendu 2D + repli 3D (sommets quantisés Int16, indices Uint16/32) | ✅ implémenté | 2e |
| **WebGL1** | Repli 2D | ✅ implémenté | 3e |
| **Canvas2D** | Repli final 2D (+ cache de buffer décalé au pan) | ✅ implémenté | 4e / plancher garanti |

Sélection : `detectCapabilities()` fait des **probes réels** (pixel de sortie lu, pas seulement `getContext`) puis `backendCandidates()` applique la préférence (`auto | canvas2d | webgl1 | webgl2 | webgpu`). Perte de contexte WebGL → repli Canvas 2D (chemin existant).

### 3.2 Soutien navigateur 2026 (matrice cible)

| Navigateur | WebGPU | WebGL2 | Canvas2D | Verdict ATLAS-DZ |
|---|---|---|---|---|
| Chrome / Edge ≥ 113 | ✅ | ✅ | ✅ | 100 % (WebGPU 3D) |
| Firefox ≥ 141 (Windows) | ✅ | ✅ | ✅ | 100 % ; Linux/macOS : WebGPU partiel → repli WebGL2 |
| Safari ≥ 26 (Sept. 2025) | ✅ | ✅ | ✅ | 100 % |
| Anciens (Chrome < 113, FF < 141, Safari < 26) | ❌ | ✅ | ✅ | Repli WebGL2 / Canvas2D — **fonctionnel** |
| Sans WebGL | — | ❌ | ✅ | Mode Canvas2D — **fonctionnel, qualité limitée** |

Couverture WebGPU ≈ 80–95 % du parc 2026 ; le repli WebGL2 est donc **obligatoire** (et existant).

### 3.3 Qualité adaptative

- `FpsMonitor` : fenêtre 30 frames, dégradation < 24 fps pendant 2 s, amélioration > 55 fps pendant 5 s (hystérésis).
- Profils low/medium/high (`quality-profile.js`) appliqués aux tolérances de simplification et au niveau de détail.
- `deviceMemoryGB` / `hardwareConcurrency` captés au boot pour le profil initial.

## 4. Anomalies connues à la baseline (non bloquantes pour P1)

| # | Anomalie | Ticket prévu |
|---|---|---|
| A1 | Import 3D en mode AUTO : les données 3D importées sont remplacées par la pyramide de démo | P0-2* (roadmap v2) |
| A2 | Retour 3D → 2D : les SHAPES initiales ne sont pas restaurées (stale state) | P0-3* (roadmap v2) |
| A3 | WebGPU `device.lost` : pas de repli automatique (rendu 3D perdu) | P0-4* (roadmap v2) |
| A4 | Cache buffer Canvas2D : aucun plafond (4K × dpr2 = buffer énorme) | P0-5* (roadmap v2) |
| A5 | Chaînes de version : telemetry `1.1.0` vs README `1.0.0` ; cache-busts hétérogènes (partiellement unifié par P0-1 : `geometry12`) | P∥ (industrialisation) |
| ~~A6~~ | ~~Re-typage Polygon→MultiPolygon sans `type`~~ | **Corrigé P0-1** (`5589dae`) |

\* Tickets de la feuille de route de fusion `ROADMAP-001` §6 (numérotation propre à ce document).

## 5. Règle de mise à jour

- Toute modification du runtime refait `node tools/baseline.mjs --json` et compare les timings (dégradation > 20 % sur une phase = régression à documenter avant merge).
- La baseline est re-scellée (nouveau BENCHMARK-000) uniquement à un Gate.
