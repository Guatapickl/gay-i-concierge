// Stub inspect.mjs for the capture checks (copied into the work folder under that name): copies
// state-source.json to state-<label>.json beside itself.
import { copyFileSync } from 'node:fs';
copyFileSync(new URL('state-source.json', import.meta.url), new URL(`state-${process.argv[2]}.json`, import.meta.url));
