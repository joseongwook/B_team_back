const express = require('express');
const router = express.Router();
const memberRoutes = require('../controllers/memberController');
const { authenticateToken } = require('../middleware/authenticateToken');

router.post('/login', memberRoutes.login);
router.get('/me', authenticateToken, memberRoutes.getCurrentUser);
router.get('/mypage', authenticateToken, require('../controllers/shopController').getMyPage);
router.post('/join', memberRoutes.join);
module.exports = router;