const express = require('express');
const router = express.Router();
const adminProductController = require('../controllers/adminProductController');


router.get('/getData', adminProductController.getProduct);
router.get('/searchList',adminProductController.getProductList)
router.delete('/deleteData',adminProductController.deleteProduct);
module.exports = router;