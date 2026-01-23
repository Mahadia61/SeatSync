-- 1. Create the Database
CREATE DATABASE IF NOT EXISTS snkh_hall_db;
USE snkh_hall_db;

-- 2. Create Users Table (Stores both Students and Admins)
-- We use a 'role' column to differentiate between them.
CREATE TABLE users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    university_id VARCHAR(20) NOT NULL UNIQUE, -- e.g., '1804055' (Student ID) or 'ADMIN01'
    full_name VARCHAR(100) NOT NULL,
    email VARCHAR(100) NOT NULL UNIQUE,
    password VARCHAR(255) NOT NULL, -- In a real app, this should be hashed (e.g., bcrypt)
    department VARCHAR(50), -- e.g., 'CSE', 'EEE'
    batch VARCHAR(10),      -- e.g., '2021'
    cgpa DECIMAL(3, 2),     -- Useful for merit-based allocation
    role ENUM('student', 'admin') DEFAULT 'student',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 3. Create Rooms Table
-- Tracks the physical rooms and their capacity.
CREATE TABLE rooms (
    id INT AUTO_INCREMENT PRIMARY KEY,
    room_number VARCHAR(10) NOT NULL UNIQUE, -- e.g., '304', '401-A'
    floor INT NOT NULL,
    capacity INT NOT NULL DEFAULT 4, -- Standard room capacity (e.g., 4 students)
    current_occupancy INT DEFAULT 0, -- How many students are currently inside
    status ENUM('available', 'full', 'maintenance') DEFAULT 'available'
);

-- 4. Create Applications Table
-- Stores requests from students who want a room.
CREATE TABLE applications (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    desired_room_id INT, -- Optional: if they requested a specific room
    status ENUM('pending', 'approved', 'rejected') DEFAULT 'pending',
    application_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (desired_room_id) REFERENCES rooms(id) ON DELETE SET NULL
);

-- 5. Create Allocations Table
-- The final record of who is actually living where.
CREATE TABLE allocations (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    room_id INT NOT NULL,
    allocated_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
);

-- ==========================================
-- DUMMY DATA FOR TESTING (OPTIONAL)
-- ==========================================

-- Insert an Admin
INSERT INTO users (university_id, full_name, email, password, role) 
VALUES ('ADMIN01', 'Hall Provost', 'provost@cuet.ac.bd', 'admin123', 'admin');

-- Insert a few Students (CSE Batch)
INSERT INTO users (university_id, full_name, email, password, department, batch, cgpa, role) 
VALUES 
('1904001', 'Rahim Uddin', 'rahim@gmail.com', 'pass123', 'CSE', '2019', 3.75, 'student'),
('1904002', 'Karim Hasan', 'karim@gmail.com', 'pass123', 'CSE', '2019', 3.60, 'student');

-- Insert a few Rooms
INSERT INTO rooms (room_number, floor, capacity, current_occupancy, status) 
VALUES 
('101', 1, 4, 0, 'available'),
('102', 1, 4, 0, 'available'),
('201', 2, 2, 0, 'available'); -- Maybe a senior room with less capacity

USE snkh_hall_db;

-- 1. Create the Groups Table (Notice the backticks around `groups`)
CREATE TABLE `groups` (
    id INT AUTO_INCREMENT PRIMARY KEY,
    group_code VARCHAR(20) NOT NULL UNIQUE, 
    leader_id INT NOT NULL,                 
    batch VARCHAR(10) NOT NULL,             
    is_locked BOOLEAN DEFAULT FALSE,        
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 2. Update Users Table to link to Groups
ALTER TABLE users ADD COLUMN group_id INT DEFAULT NULL;

-- Notice we also use backticks here for the reference
ALTER TABLE users ADD CONSTRAINT fk_user_group FOREIGN KEY (group_id) REFERENCES `groups`(id) ON DELETE SET NULL;