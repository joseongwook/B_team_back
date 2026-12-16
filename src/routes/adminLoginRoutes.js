const express = require('express');
const router = express.Router();
const adminLoginController = require('../controllers/adminLoginController');

router.post('/', adminLoginController.adminLogin);
router.get('/', adminLoginController.adminSession)

module.exports = router;