const jwt = require('jsonwebtoken');
require('dotenv').config();

// 1. Base Security: Checks if the user is logged in at all
const verifyToken = (req, res, next) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
        return res.status(403).json({ message: "Access Denied: No Token Provided" });
    }

    try {
        // Use the secret from .env instead of a hardcoded string
        const verified = jwt.verify(token, process.env.JWT_SECRET);
        req.user = verified; 
        next(); 
    } catch (err) {
        res.status(401).json({ message: "Invalid or Expired Token" });
    }
};

// 2. Admin Shield: Specifically checks if the logged-in user is an admin
const verifyAdmin = (req, res, next) => {
    // This depends on verifyToken being called first
    if (!req.user || req.user.role !== 'admin') {
        return res.status(403).json({ message: "Forbidden: Admin access required" });
    }
    next();
};

module.exports = { verifyToken, verifyAdmin };