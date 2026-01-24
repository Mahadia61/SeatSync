DROP DATABASE IF EXISTS snkh_hall_db;
CREATE DATABASE snkh_hall_db;
USE snkh_hall_db;

-- 1. GROUPS TABLE (Created first so Users can reference it)
CREATE TABLE `groups` (
    id INT AUTO_INCREMENT PRIMARY KEY,
    group_code VARCHAR(20) NOT NULL UNIQUE,
    leader_id INT NOT NULL,
    batch VARCHAR(10), -- Stores the primary batch of the group
    is_locked BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 2. USERS TABLE
CREATE TABLE users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    university_id VARCHAR(20) NOT NULL UNIQUE,
    full_name VARCHAR(100) NOT NULL,
    email VARCHAR(100) NOT NULL,
    password VARCHAR(255) NOT NULL,
    department VARCHAR(50),
    batch VARCHAR(10), -- Used for scoring (2020=5, 2021=4, etc.)
    cgpa DECIMAL(3, 2),
    result_pdf VARCHAR(255),
    role ENUM('student', 'admin') DEFAULT 'student',
    group_id INT DEFAULT NULL,
    FOREIGN KEY (group_id) REFERENCES `groups`(id) ON DELETE SET NULL
);

-- Add Foreign Key for leader_id after users table exists
ALTER TABLE `groups` ADD FOREIGN KEY (leader_id) REFERENCES users(id) ON DELETE CASCADE;

-- 3. ROOMS TABLE
CREATE TABLE rooms (
    id INT AUTO_INCREMENT PRIMARY KEY,
    room_number VARCHAR(10) NOT NULL UNIQUE,
    floor INT NOT NULL,
    capacity INT NOT NULL DEFAULT 4,
    current_occupancy INT DEFAULT 0,
    status ENUM('available', 'full', 'maintenance') DEFAULT 'available'
);

-- 4. APPLICATIONS TABLE
CREATE TABLE applications (
    id INT AUTO_INCREMENT PRIMARY KEY,
    group_id INT NOT NULL,
    pref_room_1 VARCHAR(10),
    pref_room_2 VARCHAR(10),
    pref_room_3 VARCHAR(10),
    pref_room_4 VARCHAR(10),
    status ENUM('pending', 'approved', 'rejected') DEFAULT 'pending',
    application_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (group_id) REFERENCES `groups`(id) ON DELETE CASCADE
);

-- 5. ALLOCATIONS TABLE
CREATE TABLE allocations (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    room_id INT NOT NULL,
    allocated_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
);

-- 6. CREATE THE ADMIN ACCOUNT
-- Using 'admin123' as plain text to match your current server.js logic
INSERT INTO users (university_id, full_name, email, password, role) 
VALUES ('ADMIN01', 'Provost Admin', 'admin@cuet.ac.bd', 'admin123', 'admin');