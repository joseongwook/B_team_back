const express = require('express');
const router = express.Router();
const adminDashBoardRoutes = require('../controllers/adminDashBoardController');
const { authenticateToken, requireAdmin } = require('../middleware/authenticateToken');

router.use(authenticateToken, requireAdmin);
router.get('/getData', adminDashBoardRoutes.getDashBoard);
module.exports = router;