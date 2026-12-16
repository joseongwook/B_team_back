const express = require('express');
const router = express.Router();
const loginController = require('../controllers/loginController');


router.post('/', loginController.login);
router.get('/', loginController.getSession)

module.exports = router;
