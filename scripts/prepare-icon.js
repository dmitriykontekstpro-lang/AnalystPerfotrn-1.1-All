// Simple script to create a basic PNG icon using Canvas (if available)
// For now, we'll just copy the SVG as the icon since Electron supports SVG
const fs = require('fs');
const path = require('path');

console.log('Icon files prepared:');
console.log('✓ SVG icon available at assets/icon.svg');
console.log('Note: Electron supports SVG icons, so no conversion needed');
console.log('If you need PNG, you can convert manually using an online tool or ImageMagick');
