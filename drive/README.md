# Blipscope Drive

Scores your internet from 1 to 100 on every drive and turns the route into a glowing 3D map.

**Live:** https://badrian404.github.io/blipscope/drive/

Open it on your phone, tap **Start drive**, allow location, and keep the page open and the screen on.
Browsers stop GPS and testing when the page is in the background.

## What it does

- Sends one small request at a time to each chosen site and counts the replies. One "packet" is one
  request and its reply, at most 16 a second per site. It is not a count of raw network packets.
- Saves a sample every second: location, packets per second, reply time, loss and score.
- Shows a trip summary, a rewind slider, a fly-along camera and all your drives on one map.
- Has a phone layout and a wide layout for a car screen or laptop.

## Score

60% packets per second, 25% reply time (20 ms is perfect, 200 ms scores nothing), 15% loss.
No replies at all scores 1. A drive's score is the average along the route.

## Privacy

Drives stay in the browser (IndexedDB). There is no server and no analytics on this page. The map comes
from OpenFreeMap, which can see which areas are requested, and each tested site sees the requests.

## Files

| File | What it holds |
| --- | --- |
| `app.js` | Screens, settings and the drive recorder |
| `probe.js` | The worker that tests the sites |
| `route.js` | Scoring and trip statistics |
| `tiles.js` | OpenStreetMap vector tiles: decoding and building the 3D world |
| `scene.js` | The 3D renderer, touch controls and camera flight |
| `store.js` | Saved drives and settings |
| `example.json` | Made-up example drives, shown until you record one |

No build step. To run it locally, serve the folder (`python3 -m http.server`) and open `/drive/`.
Add `#simulate` to the address to try it at a desk: it fakes a drive across lower Manhattan with real tests.

Map data © OpenStreetMap contributors, tiles by OpenFreeMap and OpenMapTiles.
