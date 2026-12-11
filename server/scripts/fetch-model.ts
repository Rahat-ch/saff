// Downloads the tilawa model into $TILAWA_CACHE_DIR (default ~/.cache/tilawa) so the server starts warm.
import { loadModel } from "../src/recognize.ts";

const tilawa = await loadModel();
console.log(`[fetch-model] ready: ${tilawa.model.id} (${tilawa.model.tier})`);
await tilawa.dispose();
