const express = require('express');
const verifytoken = require('../middleware/authMidleware');
const authorizeRoles = require('../middleware/roleMiddleware');
const upload = require('../middleware/uploadMiddleware');
const {
    createFest,
    getPublishedFests,
    getManageableFests,
    getManageableFestById,
    getFestById,
    updateFest,
    updateFestStatus,
    assignCoordinatorsToFest,
    getFestCoordinators,
    unassignCoordinatorFromFest
} = require('../controller/festController');

const router = express.Router();

// Public fest discovery
router.get('/', getPublishedFests);

// College Admin & assigned Coordinator fest management
router.get('/manage', verifytoken, authorizeRoles('collegeAdmin', 'coordinator'), getManageableFests);
router.get('/manage/:id', verifytoken, authorizeRoles('collegeAdmin', 'coordinator'), getManageableFestById);
router.post('/', verifytoken, authorizeRoles('collegeAdmin'), upload.single('banner'), createFest);
router.get('/:id', getFestById);
router.put('/:id', verifytoken, authorizeRoles('collegeAdmin', 'coordinator'), upload.single('banner'), updateFest);
router.patch('/:id/status', verifytoken, authorizeRoles('collegeAdmin', 'coordinator'), updateFestStatus);

// Coordinator assignment management for a fest
router.post('/:id/coordinators', verifytoken, authorizeRoles('collegeAdmin'), assignCoordinatorsToFest);
router.get('/:id/coordinators', verifytoken, authorizeRoles('collegeAdmin', 'coordinator'), getFestCoordinators);
router.delete('/:id/coordinators/:coordinatorId', verifytoken, authorizeRoles('collegeAdmin'), unassignCoordinatorFromFest);

module.exports = router;
