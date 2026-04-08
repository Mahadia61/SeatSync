const fs = require('fs');
const path = require('path');

// Get the option from the command line (e.g., --css, --js, --all)
const mode = process.argv[2]; 
const targetFolder = './frontend'; 

if (!['--css', '--js', '--all'].includes(mode)) {
    console.log("❌ Please specify an option:");
    console.log("   node clean-files.js --css   (Removes stylesheets and style blocks)");
    console.log("   node clean-files.js --js    (Removes script tags and inline events)");
    console.log("   node clean-files.js --all   (Removes both CSS and JS)");
    process.exit(1);
}

function stripHTMLFile(filePath) {
    let content = fs.readFileSync(filePath, 'utf8');
    const originalLength = content.length;

    // --- CSS REMOVAL LOGIC ---
    if (mode === '--css' || mode === '--all') {
        // Remove <link> tags for stylesheets
        content = content.replace(/<link [^>]*rel=["']stylesheet["'][^>]*>/gi, '');
        // Remove <style> blocks
        content = content.replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '');
        // Remove inline style attributes
        content = content.replace(/\sstyle=["'][^"']*["']/gi, '');
    }

    // --- JS REMOVAL LOGIC ---
    if (mode === '--js' || mode === '--all') {
        // Remove <script> blocks
        content = content.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '');
        // Remove inline JS event handlers (onclick, onload, etc.)
        content = content.replace(/\son\w+=["'][^"']*["']/gi, '');
    }

    fs.writeFileSync(filePath, content, 'utf8');
    console.log(`✅ Processed: ${path.basename(filePath)} (${originalLength - content.length} chars removed)`);
}

function processFolder(folder) {
    if (!fs.existsSync(folder)) {
        console.error(`Folder "${folder}" not found.`);
        return;
    }
    const files = fs.readdirSync(folder);
    files.forEach(file => {
        const fullPath = path.join(folder, file);
        if (fs.statSync(fullPath).isDirectory()) {
            processFolder(fullPath);
        } else if (file.endsWith('.html')) {
            stripHTMLFile(fullPath);
        }
    });
}

console.log(`🚀 Mode: ${mode}. Starting cleanup in ${targetFolder}...`);
processFolder(targetFolder);
console.log("\n✨ Cleanup finished successfully.");