const express = require('express');
const router = express.Router();
const productRoutes = require('../controllers/productController');


// 패밀리 상품 목록 조회
router.get('/family', productRoutes.getFamily);

// 상품 상세 정보 조회
router.get('/detail/:id', productRoutes.getProductDetail);

module.exports = router;