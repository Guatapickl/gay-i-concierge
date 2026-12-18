// Build the exact App Hosting upload zip the Firebase CLI would make from a
// folder, using the CLI's own createSourceDeployArchive and the folder's
// firebase.json ignore list, without deploying anything.
// Usage: node preview-upload.cjs <source dir> <out zip>
const fs = require('fs');
const path = require('path');
const util = require('/opt/homebrew/lib/node_modules/firebase-tools/lib/deploy/apphosting/util.js');

(async () => {
  const [src, out] = process.argv.slice(2);
  if (!src || !out) { console.error('usage: node preview-upload.cjs <source dir> <out zip>'); process.exit(2); }
  if (fs.existsSync(out)) { console.error(`refusing to overwrite ${out}`); process.exit(2); }
  const fb = JSON.parse(fs.readFileSync(path.join(src, 'firebase.json'), 'utf8'));
  const config = { ...fb.apphosting, ignore: [...fb.apphosting.ignore] };
  const tmp = await util.createSourceDeployArchive(config, path.resolve(src));
  fs.copyFileSync(tmp, out);
  fs.unlinkSync(tmp);
  console.log(out);
})().catch(e => { console.error(e); process.exit(1); });
