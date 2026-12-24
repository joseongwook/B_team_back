const express = require('express');
const router = express.Router();
const mainController = require('../controllers/mainController');

// 메인 재구매 추천 상품 목록 조회
router.get('/reorder', mainController.getReorderItems);

// 메인 할인 상품 목록 조회 (Contents02 탭 1~5 공용)
router.get('/sale', mainController.getSaleItems);

module.exports = router;