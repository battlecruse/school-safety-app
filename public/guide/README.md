# 점검 안내 사진 (guide assets)

- 출처: 경기도교육청 「학교 안전점검의 날 체크리스트용 가이드(학생·교사·시설담당자용)」(2016.3.31)
- 구조화 데이터: `src/data/inspectionGuide.generated.json` (항목 id, 분야, 점검 요소, ◯·△·X 판정 기준, 사진 목록)
- 파일명: `<항목id>-<번호>.webp` (사진, 최대 800px) / `<항목id>-form-<번호>.webp` (4.1.x 서식 스캔 페이지, 최대 1000px)
- JSON의 `photos[].src`는 `guide/...` 형태 → 사이트에서는 `${basePath}/${src}` (basePath `/school-safety-app`)로 사용
- `mark`: `X`=결함/이상있음, `T`=관리자확인필요(△), `O`=상태좋음/이상없음(◯), `null`=가이드에 판정 표기 없음
- `captionShared: true` 이면 가이드가 사진 여러 장에 캡션 하나만 달아 둔 경우
