const mysql = require('mysql2');

const pool = mysql.createPool({
    host: 'localhost',
    user: 'root',
    password: 'mahadia@2004', 
    database: 'snkh_hall_db',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

// This line is the most important part!
// It converts the old-school connection into a modern "Promise" connection
module.exports = pool.promise();