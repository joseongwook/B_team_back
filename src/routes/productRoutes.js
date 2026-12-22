const express = require('express');
const router = express.Router();
const productRoutes = require('../controllers/productController');


// 패밀리 상품 목록 조회
router.get('/list/:id', productRoutes.getProduct);
router.get('/list/categories/:id', productRoutes.getProductCategories);
router.get('/list/filters/:id', productRoutes.getProductFilters);

// 상품 상세 정보 조회
router.get('/detail/:id', productRoutes.getProductDetail);

module.exports = router;