const express = require('express');
const router = express.Router();
const memberRoutes = require('../controllers/memberController');

router.post('/login', memberRoutes.login);
router.get('/getSession', memberRoutes.getSession);
router.post('/logout', memberRoutes.logout);
router.post('/join', memberRoutes.join);
module.exports = router;