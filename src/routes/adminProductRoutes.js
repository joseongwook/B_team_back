const express = require('express');
const router = express.Router();
const adminProductController = require('../controllers/adminProductController');


router.get('/getData', adminProductController.getProductList);

module.exports = router;