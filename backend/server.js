// SeatSync Main Server Entry Point
const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const fs = require('fs');
const path = require('path');

// Import modular routes
const studentRoutes = require('./routes/studentRoutes');
const adminRoutes = require('./routes/adminRoutes');

const app = express();

// --- Middleware ---
app.use(cors());
app.use(express.json());

// --- Setup Uploads Folder ---

const uploadDir = './uploads';
if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir);
}
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));


app.use('/api', studentRoutes);


app.use('/api/admin', adminRoutes);

// --- Server Startup ---
const PORT = 5000;
app.listen(PORT, () => {
    console.log(`✅ SeatSync Backend running on http://localhost:${PORT}`);
    console.log(`🚀 Student Routes: /api/*`);
    console.log(`🛡️  Admin Routes: /api/admin/*`);
});