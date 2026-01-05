const fs = require('fs');
try {
    const pdf1 = require('pdf-parse');
    console.log('Require pdf-parse:', typeof pdf1);
    if (typeof pdf1 === 'object') console.log('Keys:', Object.keys(pdf1));

    // Попробуем найти index.js или package.json
    console.log('Module paths:', require.resolve('pdf-parse'));

} catch (e) {
    console.error('Error:', e.message);
}
