const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
fs.mkdirSync(path.join(root, 'wwwroot', 'vendor'), {recursive:true});
fs.copyFileSync(path.join(root, 'node_modules', '@microsoft', 'signalr', 'dist', 'browser', 'signalr.min.js'), path.join(root, 'wwwroot', 'vendor', 'signalr.min.js'));
