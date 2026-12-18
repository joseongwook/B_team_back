const express = require('express');
const router = express.Router();
const adminDashBoardRoutes = require('../controllers/adminDashBoardController');

router.get('/getData', adminDashBoardRoutes.getDashBoard);
module.exports = router;