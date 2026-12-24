# 관리자 백엔드 테스트 및 코드 리뷰

검토일: 2026-12-22. 대상: 관리자 상품 9개, 회원 6개, 대시보드 1개 API 및 공통 인증·업로드·로그인 처리.

최종 자동 검증: **64개 항목 중 55개 통과, 9개 실패**. 실제 DB 조회는 정상 실행되었으며 실패는 데이터 정합성·저장 누락·입력 오류 응답 검증에서 발생했다. 실패 항목은 아래에 재현 근거와 함께 기록했다.

## 실행 방식과 범위

- `node scripts/admin-audit.cjs --live`: 실제 DB에는 SELECT만 허용한다. 상품 통계·목록·검색·가격·상태·카테고리·상세, 전체 카테고리의 필터, 회원 통계·목록·검색·상태·등급·가입기간·정렬·상세·CSV, 대시보드를 실행한다.
- 등록·수정·삭제·일괄 변경은 DB 대역으로 실행한다. SQL과 파라미터, 처리 결과, commit/rollback 호출을 검사하며 실제 DB에는 쓰지 않는다.
- 로컬 Express HTTP 서버에 실제 관리자 라우터를 연결하여 16개 경로의 비로그인 401, 일반 회원 403, 관리자 입력 오류, 빈 본문, 지원하지 않는 이미지의 오류 응답을 검사한다. 테스트 전용 서명 키는 감사 프로세스에서만 사용한다.
- `node scripts/admin-audit.cjs`: DB 없이 변경 로직과 HTTP 검증을 재실행한다.
- 관리자 컨트롤러·라우트·인증 미들웨어의 `node --check` 통과.
- 상세 결과: `docs/admin-audit-results.json`. 알려진 결함을 검출하면 의도적으로 종료 코드 1을 반환한다. 테스트 중 발생하는 의도적인 JSON/DB 오류 로그는 테스트 실패 수와 별개다.

**한계:** 프런트엔드 화면은 실행하지 않았다. 실제 DB에 상품 등록/변경 후 재조회하는 통합 테스트, 정상 이미지 파일 저장·삭제, 대량 요청·동시성·성능 테스트는 수행하지 않았다. DB 대역에서 통과한 쓰기 로직의 DB 제약조건 및 트리거 호환성을 보장하지 않는다. 전 엔드포인트를 검토했지만 모든 데이터 조합과 화면 흐름의 완전 검증은 아니다.

## 재현한 문제

### 1. [P1] 상품 수정 성공 후에도 10개 입력값이 저장되지 않음

`src/controllers/adminProductController.js:959`의 UPDATE에는 등록에서 지원하는 `shipping_type_id`, `shipping_fee`, `free_shipping_min`, `low_stock_threshold`, `unit_quantity`, `unit_name`, `unit_base_quantity`, `selling_point`, `return_policy`, `delivery_guide`가 없다. 해당 값을 변경해 저장해도 성공 응답만 반환되고 기존 값이 남는다. 등록과 수정에서 공통 필드 매핑 및 검증을 사용하고 저장 후 재조회로 검증해야 한다. DB 대역에서 UPDATE의 누락을 확인했다.

### 2. [P2] 상품 초기 목록이 최신 상품을 건너뜀

`src/controllers/adminProductController.js:65`의 `LIMIT 1,5`는 오프셋 1이다. 검색 API의 1페이지와 상품이 다르다. 실제 DB에서 초기 목록과 검색 첫 페이지의 ID 배열 불일치를 재현했다. `LIMIT 5 OFFSET 0`으로 맞춰야 한다. 같은 SQL의 부모 카테고리 서브쿼리도 `c2.category_name` 대신 `c.category_name`을 반환하여 하위 이름을 중복 표시한다.

### 3. [P2] 상품 초기 페이지 정보가 유효하지 않음

`src/controllers/adminProductController.js:75`는 배열인 `initListData`의 존재하지 않는 `totalCount`를 읽는다. 응답의 `totalCount`는 누락되고 `totalPage`는 JSON에서 null이 된다. 실제 DB 결과로 재현했다. 목록과 동일한 조건의 COUNT 쿼리가 필요하다.

### 4. [P2] 신규 연결 옵션의 선택한 옵션 ID가 사라짐

`src/controllers/adminProductController.js:826`은 `linked_o_id`에 항상 NULL을 삽입한다. 수정에서는 `linkedOptionId`를 전달하므로 등록과 수정 결과도 다르다. DB 대역에 연결 상품과 옵션 ID를 전달하여 ID가 SQL 인자에서 누락되는 것을 확인했다.

### 5. [P2] 존재하지 않는 회원도 변경·삭제 성공 건수에 포함

`src/controllers/adminMemberController.js:278`은 없는 회원을 건너뛰지만 `:310`은 요청 ID 개수를 성공 건수로 반환한다. `:338`의 삭제도 실제 `affectedRows`를 사용하지 않는다. DB 대역에서 조회 0건/변경 0건인데 성공 1건으로 반환하는 것을 재현했다. 전체 대상의 존재 여부를 먼저 확인하거나 실제 처리 건수를 반환해야 한다.

### 6. [P2] CSV에 목록에서 선택한 상태 필터가 적용되지 않음

`src/controllers/adminMemberController.js:345`의 내보내기에는 목록의 status 조건이 없다. 예를 들어 제한 회원만 선택하고 내려받아도 상태와 무관한 회원이 포함된다. DB 대역으로 상태 파라미터 누락을 확인했다. 목록과 CSV가 동일한 필터 생성 함수를 사용해야 하며 정렬도 일치시켜야 한다. Express 5의 `req.query`는 getter이므로 `req.query = exportParams`로 덮어쓰는 코드도 제거하는 편이 맞다.

### 7. [P2/정책 확인] 제한 회원을 정상 복구해도 블랙리스트가 남음

`src/controllers/adminMemberController.js:285`는 RESTRICTED로 바꿀 때만 blacklist를 Y로 바꾸고 ACTIVE 복구 시에는 이전 값을 유지한다. DB 대역에서 정상 상태와 blacklist Y 조합을 확인했다. 상태와 블랙리스트가 독립적인 정책인지 확인하고, 정상 복구가 제한 해제를 뜻한다면 두 값을 함께 갱신해야 한다.

### 8. [P2] 상품 등록 API에 빈 본문을 보내면 500 반환

`src/controllers/adminProductController.js:684`는 `req.body.payload`를 직접 읽는다. Content-Type과 본문 없이 인증된 POST를 보내면 TypeError가 발생해 사용자 입력 오류가 서버 오류로 반환된다. 실제 로컬 HTTP 요청으로 500을 재현했다. `req.body?.payload` 및 payload의 객체 형태를 검증해야 한다.

위 8개 항목 중 초기 목록의 ID 불일치와 페이지 정보가 각각 실패하므로 자동 검증 실패 항목은 9개다.

## 코드 리뷰로 추가 확인한 문제

### 9. [P1] 정지·탈퇴 및 관리자 권한 변경이 인증에 반영되지 않음

`src/controllers/memberController.js:62`의 로그인 조회는 탈퇴 여부·회원 상태를 검사하지 않는다. 정상 비밀번호라면 정지·탈퇴 계정에도 토큰을 발급하는 흐름이다. `src/middleware/authenticateToken.js:14`와 `:27`도 토큰의 uid/adminYn만 신뢰하며 현재 회원 상태와 관리자 권한을 확인하지 않는다. 따라서 관리자 회원 정지/삭제의 실제 접근 차단 효과가 없다. 현재 회원 상태 및 관리자 권한 확인이나 기존 세션 무효화 정책이 필요하다. 코드 흐름으로 확인했으며 실제 계정 정지·삭제와 로그인은 실행하지 않았다.

### 10. [P2] 삭제 상품이 관리자 통계에 포함됨

`src/controllers/adminProductController.js:61`의 `p_view_yn = 'N' OR p_status = '3' AND del_yn = 'N'`는 AND 우선순위 때문에 삭제된 숨김 상품도 센다. 괄호로 노출/상태 조건을 묶어야 한다. 대시보드 컨트롤러 `:4-8`의 통계에는 `del_yn = 'N'` 조건 자체가 없다. 삭제해도 대시보드 상품 수와 재고 목록이 그대로 남을 수 있다.

### 11. [P2] 재고 부족 기준과 재고 집계가 일치하지 않음

`src/controllers/adminProductController.js:62`, `src/controllers/adminDashBoardController.js:5`는 상품별 `low_stock_threshold`를 SELECT하면서 실제 판정은 고정 10으로 한다. 상세는 활성 옵션만 집계하지만 통계·검색은 비활성 옵션까지 더한다. 옵션을 비활성화하거나 부족 기준을 바꾸면 상세와 관리자 경고가 달라질 수 있다.

### 12. [P2] 상품 수정이 옵션 단위 수량을 지움

`src/controllers/adminProductController.js:608`은 기존 옵션 수정마다 `unit_quantity = NULL`로 설정한다. 단위 수량이 있던 상품을 이름이나 재고만 수정해도 값이 사라진다. 입력에 없으면 보존하고 명시적으로 수정한 경우에만 갱신해야 한다.

### 13. [P2] 이미지 저장과 DB 트랜잭션이 분리되어 고아 파일이 남음

`src/routes/adminProductRoutes.js:15`의 diskStorage가 컨트롤러 검증 전에 저장한다. 필수값 오류, 중복 SKU, DB 롤백 시 업로드 파일을 정리하는 코드가 없다. 수정에서 기존 이미지 DB 행을 삭제할 때 실제 파일도 정리하지 않는다. 저장 실패 보상 처리와 성공 후 제거된 이미지 파일 정리가 필요하다. 기존 파일에 영향을 주지 않도록 파일 생성·삭제 재현은 하지 않았다.

### 14. [P2] 대시보드 orderCount가 주문이 아닌 상품 상태를 집계

`src/controllers/adminDashBoardController.js:7`은 `products GROUP BY p_status`를 `orderCount`로 반환한다. 프런트에서 주문 통계로 사용한다면 잘못된 숫자다. 상품 상태 통계라면 응답 이름과 화면 설명을 통일해야 한다. 프런트가 검토 범위에 없어 소비 측 사용은 확인하지 않았다.

### 15. [P2] 신규 연결 상품의 기본 옵션 생성 규칙이 수정과 다름

`src/controllers/adminProductController.js:835`는 연결 옵션만 있어도 stockQty가 있으면 기본 DIRECT 옵션을 추가한다. 수정의 `saveUpdatedProductOptions`는 LINKED가 있으면 기본 옵션을 만들지 않는다. 새 상품을 같은 값으로 다시 저장하는 것만으로 옵션과 재고가 달라질 수 있다.

## 정상 확인한 부분과 다음 검증

전체 16개 관리자 경로의 비로그인/일반 회원 권한 차단, 기본 조회 SQL 실행, 잘못된 ID·상태·JSON의 주요 검증, 상품 일괄 상태 변경의 중복 ID 정규화와 없는 상품 롤백, 등록 중 DB 오류 롤백, 지원하지 않는 이미지의 구조화된 400 응답은 통과했다. DB 대역 등록 성공은 실제 FK/제약조건 검증 결과가 아니다.

우선순위는 회원 정지·탈퇴의 인증 반영 및 상품 수정 누락 → 목록·페이지 정보·연결 옵션·CSV·처리 건수 → 통계·이미지 정리다. 실제 쓰기 기능은 별도 테스트 DB와 업로드 디렉터리에서 등록→상세→수정→상세→삭제 전체 흐름을 추가 검증해야 한다. 이 검토에서는 제품 코드를 수정하지 않았다.
