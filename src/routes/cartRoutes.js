const express = require('express');
const router = express.Router();
const cartRoutes = require('../controllers/cartController');



const { authenticateToken } = require('../middleware/authenticateToken');
router.get('/getCart', authenticateToken, cartRoutes.getCart);
router.post('/items', authenticateToken, cartRoutes.addItem);
router.patch('/items/:cartId', authenticateToken, cartRoutes.updateQuantity);
router.delete('/items/:cartId', authenticateToken, cartRoutes.deleteItem);
module.exports = router;