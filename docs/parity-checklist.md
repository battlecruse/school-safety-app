# v6.16.3 기능 대응표

원본 Apps Script v6.16.3의 화면과 `client.js` / `server.gs` 함수를 PWA에 대응한 목록입니다.

- matched: PWA에 같은 동작이 있습니다.
- added now: 이번 감사에서 비어 있던 화면이나 동작을 넣었습니다.
- replaced: PWA에서 다른 방식으로 같은 결과를 냅니다.
- not applicable: Apps Script 전용이라 PWA에 둘 수 없습니다.

## 요약

| 상태 | 개수 |
| --- | ---: |
| matched | 293 |
| added now | 11 |
| replaced | 97 |
| not applicable | 21 |
| 합계 | 422 |

2026-12-07 시각 재검수: 이전 292 matched는 함수 이름 대응이었고, 화면이 원본과 같다고 보장하지 않았습니다. 다크 모드에서 `--card`가 하얗게 덮여 글자가 사라진 문제, 버튼 `color: inherit`, 상단 고정 알림, 장소 0곳의 잘못된 빈 화면, 내 점검 목록·신고 마법사·도넛·고장 시트·설정/장소 배치를 원본에 맞춰 고쳤습니다. 원본과 같은 그라데이션 버튼·배지의 낮은 대비(흰색/주황·초록)는 원본 그대로 두었습니다. 점검일·기한·재알림 숫자는 학교 설정 카드의 접힌 항목에 남겨 기능은 유지합니다. 메일은 보내지 않습니다.

화면 34, client.js 148, server.gs 240 (같은 이름의 함수는 한 줄).

## 화면 · 모달 · 버튼 · 설정

| 원본 | PWA | 상태 |
| --- | --- | --- |
| 홈 헤더 (학년도, 학교명, 인사, 통계 칩) | facility.tsx header.hd.home | matched |
| 새로고침 | 원본에 없는 상시 ↻ 버튼은 두지 않음 | matched |
| QR·초대 | header.hd-act, Home share, QR modal | matched |
| 관리자/담당자 배지와 🔐 | admbadge, PinBox, enterAdmin/unlockPin | matched |
| 사용 금지 경고 상자 | Home banned alert | matched |
| 홈 큰 버튼 3개와 개수 배지 | Home .act | matched |
| 담당 장소 카드, 완료/주기/분야 알약, 초록 줄 | PlaceRow | matched |
| 모두 이상 없음 | Home .btn.green, saveOk | matched |
| 사용설명서 본문 (담당자/관리자, 단계, FAQ) | manual-sheet.tsx MANUAL | added now |
| 하단 내비 (큰 아이콘, 활성 막대, 데스크톱 알약) | nav.nav | matched |
| 신고 1단계 검색·건물·층·자주 쓰는 장소·직접 입력 | report-wizard step 1 | matched |
| 금지 장소 빨간 테두리, 점검 완료 ✓ | chip.ban, chip .ck | matched |
| 고른 장소 카드와 바꾸기, 이상 없어요/고장 있어요 | picked, step 1 card | matched |
| 신고 2단계 분야 타일, 체크 칩, 고정 이전/다음 | tiles, items, wbar | matched |
| 신고 3단계 점선 사진, 긴급 스위치, 신고 버튼 | cam, switch, btn.hot | matched |
| 신고 완료 화면과 색종이 | report-wizard .success, Confetti | added now |
| 처리현황 필터 알약과 건수 | OpenList .tabs .n | matched |
| D-N·기한 지남·기한 없음 배지 | OpenList pills | matched |
| 고장 상세, 조치중, 완료 사진 | FaultDetail 하단 시트, updateFault | matched |
| 통계 제목, 3칸, 도넛, 장소별, 분야, 반복, 다가오는 점검 | Dash | matched |
| 구글 시트 / PDF 보고서 버튼 | Dash .btns, AdminReports | matched |
| 법정점검 증빙 | reports.tsx AdminReports | matched |
| 관리 보라 상자, 설명서, 담당자 모드 | admbar | matched |
| 현황/장소·담당자/설정 알약 탭 | tabs.atabs | matched |
| 현황 4칸 (점검률, 지연, 남은 장소, 미조치) | OpsDash .stats.four | matched |
| 장소·담당자, 엑셀·CSV 차이 확인, 공동관리자 | PlacesAdmin | matched |
| 설정 학교/연도/본인 확인 | SettingsAdmin | matched |
| 담당자 PIN 목록·발급 (전원) | SettingsAdmin 담당자 확인 번호 | added now |
| 기타 항목을 메뉴에 올리기 | EtcPromote, saveMenu | added now |
| 선생님 화면으로 보기 | preview onViewAs | matched |
| 이름 확인 문 | NameGate, name picker | matched |
| Google 로그인, 드라이브 권한, 첫 실행, 초대, 인수 | entry-views.tsx, auth.ts | matched |
| 업데이트 배너 | app.tsx updbar | matched |
| 새 버전 감지 | sw.js, version.json | matched |

## client.js

| 원본 | PWA | 상태 |
| --- | --- | --- |
| newWizard | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| esc | React 상태, 상단 알림, 준비된 화면 | replaced |
| keyOf | React 상태, 상단 알림, 준비된 화면 | replaced |
| short | React 상태, 상단 알림, 준비된 화면 | replaced |
| qsa | React 상태, 상단 알림, 준비된 화면 | replaced |
| call | React 상태, 상단 알림, 준비된 화면 | replaced |
| loading | React 상태, 상단 알림, 준비된 화면 | replaced |
| toast | 하단 #toast, 2.2초 뒤 사라짐 | matched |
| showFatal | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| errMsg | React 상태, 상단 알림, 준비된 화면 | replaced |
| addDays | format.ts, context.tsx | matched |
| nowStr | format.ts, context.tsx | matched |
| locById | format.ts, context.tsx | matched |
| asLoc | format.ts, context.tsx | matched |
| blockedOf | format.ts, context.tsx | matched |
| monthOf | format.ts, context.tsx | matched |
| me | format.ts, context.tsx | matched |
| isMine | format.ts, context.tsx | matched |
| ask | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| loadImage | src/lib/photo.ts | matched |
| drawScaled | src/lib/photo.ts | matched |
| processPhoto | src/lib/photo.ts | matched |
| stampText | src/lib/photo.ts | matched |
| readDataUrl | src/lib/photo.ts | matched |
| openStats | format.ts, context.tsx | matched |
| renderHeader | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| goBack | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| resultPill | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| skelHome | React 상태, 상단 알림, 준비된 화면 | replaced |
| messengerText | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| copyText | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| makeQr | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| showAppQr | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| startReport | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| rememberLoc | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| pickLoc | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| renderReport | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| locChipLabel | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| renderStep1 | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| selectedList | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| keepScroll | React 상태, 상단 알림, 준비된 화면 | replaced |
| renderStep2 | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| defaultOwnerIdx | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| renderStep3 | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| renderWbar | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| saveAll | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| renderSuccess | report-wizard.tsx 신고 완료 | added now |
| confetti | report-wizard.tsx 신고 완료 | added now |
| fillPreview | 드라이브 사진 링크 (photo.ts). 시트 셀 그림 없음 | replaced |
| dueBadge | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| statusBadge | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| badges | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| renderOpen | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| updateOpenBadge | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| openDetail | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| ringSvg | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| renderDash | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| renderAdminLegacy | 관리 › 현황의 조치 흐름·직접 입력·테스트 기록 | replaced |
| adminCall | React 상태, 상단 알림, 준비된 화면 | replaced |
| openLocEditor | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| openLegalEditor | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| openEvidence | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| showQr | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| openSheet | React 상태, 상단 알림, 준비된 화면 | replaced |
| closeSheet | React 상태, 상단 알림, 준비된 화면 | replaced |
| showTab | React 상태, 상단 알림, 준비된 화면 | replaced |
| rerender | React 상태, 상단 알림, 준비된 화면 | replaced |
| refreshOpen | React 상태, 상단 알림, 준비된 화면 | replaced |
| refreshDash | React 상태, 상단 알림, 준비된 화면 | replaced |
| refreshInit | React 상태, 상단 알림, 준비된 화면 | replaced |
| bindStatic | React 상태, 상단 알림, 준비된 화면 | replaced |
| boot | React 상태, 상단 알림, 준비된 화면 | replaced |
| start | React 상태, 상단 알림, 준비된 화면 | replaced |
| BOOT | auth.ts, entry-views.tsx Google 로그인·첫 실행 | replaced |
| getTok | auth.ts, entry-views.tsx Google 로그인·첫 실행 | replaced |
| setTok | auth.ts, entry-views.tsx Google 로그인·첫 실행 | replaced |
| myName | format.ts, context.tsx | matched |
| setMyName | format.ts, context.tsx | matched |
| placeSt | format.ts, context.tsx | matched |
| firstInit | React 상태, 상단 알림, 준비된 화면 | replaced |
| pubUrl | auth.ts, entry-views.tsx Google 로그인·첫 실행 | replaced |
| provMine | auth.ts, entry-views.tsx Google 로그인·첫 실행 | replaced |
| provGuard | auth.ts, entry-views.tsx Google 로그인·첫 실행 | replaced |
| afterInit | React 상태, 상단 알림, 준비된 화면 | replaced |
| openUrl | auth.ts, entry-views.tsx Google 로그인·첫 실행 | replaced |
| initPinNoticeKey | PinBox 처음 비밀번호 1234 | matched |
| initPinNoticePending | PinBox 처음 비밀번호 1234 | matched |
| initPinNoticeDismiss | PinBox 처음 비밀번호 1234 | matched |
| showInitPinNotice | PinBox 처음 비밀번호 1234 | matched |
| pinBtnHtml | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| bindPinBtn | React 상태, 상단 알림, 준비된 화면 | replaced |
| toStaff | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| enterAdminWith | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| coPinSheet | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| pinModal | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| setupCardHtml | auth.ts, entry-views.tsx Google 로그인·첫 실행 | replaced |
| bindSetupCard | React 상태, 상단 알림, 준비된 화면 | replaced |
| namePicker | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| switchUser | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| modeBanner | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| startPreview | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| endPreview | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| previewPicker | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| needGate | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| gateHtml | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| bindGate | React 상태, 상단 알림, 준비된 화면 | replaced |
| stPill | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| cycPill | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| myUnchecked | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| placeRow | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| renderHome | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| bindPlaceBtns | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| renderCheck | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| ensureName | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| saveOk | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| markMyOk | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| aop | React 상태, 상단 알림, 준비된 화면 | replaced |
| renderAdmin | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| adminLoad | React 상태, 상단 알림, 준비된 화면 | replaced |
| prefetchAdmin | React 상태, 상단 알림, 준비된 화면 | replaced |
| refreshAdmin | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| adminErr | React 상태, 상단 알림, 준비된 화면 | replaced |
| skelCards | React 상태, 상단 알림, 준비된 화면 | replaced |
| reminderText | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| renderDash5 | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| setRecStatus | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| makeReport | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| loadXlsx | places-import.ts CSV. xlsx·드라이브 양식 사본 없음 | replaced |
| parseCsv | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| readAs | places-import.ts CSV. xlsx·드라이브 양식 사본 없음 | replaced |
| fileRows | places-import.ts CSV. xlsx·드라이브 양식 사본 없음 | replaced |
| download | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| tplXlsx | places-import.ts CSV. xlsx·드라이브 양식 사본 없음 | replaced |
| tplDrive | places-import.ts CSV. xlsx·드라이브 양식 사본 없음 | replaced |
| renderPlaces5 | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| leftTxt | places-import.ts CSV. xlsx·드라이브 양식 사본 없음 | replaced |
| coStateHtml | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| coCard | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| renderPlaces5_0 | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| showDiff | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| splitFree | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| placeEditor | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| renderSettings5 | facility.tsx / report-wizard.tsx / reports.tsx / app.tsx | matched |
| namePinsSheet | 설정 › 담당자 확인 번호 | added now |
| manBtnHtml | manual-sheet.tsx | added now |
| bindManBtns | manual-sheet.tsx | added now |
| showManual | manual-sheet.tsx | added now |
| warmCardInit | 15분 워밍 트리거. Pages는 상시 제공 | not applicable |

## server.gs

| 원본 | PWA | 상태 |
| --- | --- | --- |
| __load | Next.js 정적 페이지와 첫 실행 SetupView, createSchoolBundle | replaced |
| manualPatch__ | 앱 안 사용설명서. 문서/PDF 링크 속성은 비어 있었음 | replaced |
| findManual__ | 앱 안 사용설명서. 문서/PDF 링크 속성은 비어 있었음 | replaced |
| manualLinks__ | 앱 안 사용설명서. 문서/PDF 링크 속성은 비어 있었음 | replaced |
| api | TypeScript 모듈과 google-rest.ts | replaced |
| dropMyTriggers__ | Apps Script 캐시·트리거·스크립트 속성 | not applicable |
| sendDailyDigest | 메일 없음. 사용 금지 배너, 처리현황, 미점검 안내문 복사, 긴급 알약 | replaced |
| me__ | access.ts isSchoolOwner, assertAdmin | matched |
| installState__ | Next.js 정적 페이지와 첫 실행 SetupView, createSchoolBundle | replaced |
| doGet | Next.js 정적 페이지와 첫 실행 SetupView, createSchoolBundle | replaced |
| editUrl__ | Next.js 정적 페이지와 첫 실행 SetupView, createSchoolBundle | replaced |
| installPage__ | Next.js 정적 페이지와 첫 실행 SetupView, createSchoolBundle | replaced |
| esc__ | TypeScript 모듈과 google-rest.ts | replaced |
| scriptFolder__ | Next.js 정적 페이지와 첫 실행 SetupView, createSchoolBundle | replaced |
| ownFolder__ | Next.js 정적 페이지와 첫 실행 SetupView, createSchoolBundle | replaced |
| placeSheet__ | createSchoolBundle이 시트를 만듦 | replaced |
| 설치하기 | Next.js 정적 페이지와 첫 실행 SetupView, createSchoolBundle | replaced |
| 폴더확인 | Next.js 정적 페이지와 첫 실행 SetupView, createSchoolBundle | replaced |
| 폴더확인__ | Next.js 정적 페이지와 첫 실행 SetupView, createSchoolBundle | replaced |
| doGet0_ | Next.js 정적 페이지와 첫 실행 SetupView, createSchoolBundle | replaced |
| include | Next.js 정적 페이지와 첫 실행 SetupView, createSchoolBundle | replaced |
| onOpen | Apps Script 캐시·트리거·스크립트 속성 | not applicable |
| setup | Next.js 정적 페이지와 첫 실행 SetupView, createSchoolBundle | replaced |
| ensureSheet_ | school-data.ts 시트 읽기·헤더 | matched |
| removeEmptyDefaultSheet_ | school-data.ts 시트 읽기·헤더 | matched |
| seedIfEmpty_ | school-data.ts 시트 읽기·헤더 | matched |
| addMissingSettings_ | school-data.ts 시트 읽기·헤더 | matched |
| ensureLocationIds_ | school-data.ts, places-import.ts, facility PlacesAdmin | matched |
| ensurePhotoRoot_ | photo.ts, ensureOwnPhotoFolder. 관리자 폴더는 접근될 때만 | matched |
| installDigestTrigger_ | 메일 없음. 사용 금지 배너, 처리현황, 미점검 안내문 복사, 긴급 알약 | replaced |
| getSs0_ | school-data.ts 시트 읽기·헤더 | matched |
| headerIndex_ | school-data.ts 시트 읽기·헤더 | matched |
| lastCol_ | school-data.ts 시트 읽기·헤더 | matched |
| readRows0_ | school-data.ts 시트 읽기·헤더 | matched |
| toRow_ | school-data.ts 시트 읽기·헤더 | matched |
| getSettings0_ | saveSettings, saveSchoolSettings | matched |
| setSetting_ | saveSettings, saveSchoolSettings | matched |
| ymd_ | src/lib/format.ts, report.ts | matched |
| ym_ | src/lib/format.ts, report.ts | matched |
| fmtDT_ | src/lib/format.ts, report.ts | matched |
| toDate_ | src/lib/format.ts, report.ts | matched |
| dateStr_ | src/lib/format.ts, report.ts | matched |
| today_ | src/lib/format.ts, report.ts | matched |
| diffDays_ | src/lib/format.ts, report.ts | matched |
| addDays_ | src/lib/format.ts, report.ts | matched |
| dow_ | src/lib/format.ts, report.ts | matched |
| nextWeekday_ | src/lib/format.ts, report.ts | matched |
| isYes_ | TypeScript 모듈과 google-rest.ts | replaced |
| isOpen_ | saveRecords, saveOk, updateFault | matched |
| esc_ | TypeScript 모듈과 google-rest.ts | replaced |
| adminEmails0_ | 메일 없음. 사용 금지 배너, 처리현황, 미점검 안내문 복사, 긴급 알약 | replaced |
| isAdminEmail_ | access.ts isSchoolOwner, assertAdmin | matched |
| requireAdmin0_ | access.ts isSchoolOwner, assertAdmin | matched |
| readLocations_ | school-data.ts, places-import.ts, facility PlacesAdmin | matched |
| isDeputyActive_ | school-data.ts, places-import.ts, facility PlacesAdmin | matched |
| effectiveOwner_ | school-data.ts, places-import.ts, facility PlacesAdmin | matched |
| readPeople_ | people, NameGate, PIN hash | matched |
| recordView_ | saveRecords, saveOk, updateFault | matched |
| monthStatus_ | loadSchool, writeMonth, Dash, OpsDash | matched |
| checkDates_ | src/lib/format.ts, report.ts | matched |
| syncMonthSheetNow_ | loadSchool, writeMonth, Dash, OpsDash | matched |
| refreshMonthSheet | loadSchool, writeMonth, Dash, OpsDash | matched |
| getInitData0_ | loadSchool, writeMonth, Dash, OpsDash | matched |
| headerInfo_ | src/lib/format.ts, report.ts | matched |
| saveRecord0_ | saveRecords, saveOk, updateFault | matched |
| blockedLocations_ | saveRecords, saveOk, updateFault | matched |
| sendUrgentMail0_ | 메일 없음. 사용 금지 배너, 처리현황, 미점검 안내문 복사, 긴급 알약 | replaced |
| markMyLocationsOk0_ | saveRecords, saveOk, updateFault | matched |
| photoFolder_ | photo.ts, ensureOwnPhotoFolder. 관리자 폴더는 접근될 때만 | matched |
| savePhoto_ | photo.ts, ensureOwnPhotoFolder. 관리자 폴더는 접근될 때만 | matched |
| getOrCreateFolder_ | photo.ts, ensureOwnPhotoFolder. 관리자 폴더는 접근될 때만 | matched |
| setPreview_ | 시트 셀 미리보기 대신 사진 링크 | replaced |
| getOpenItems0_ | loadSchool, writeMonth, Dash, OpsDash | matched |
| knownPhotos_ | photo.ts, ensureOwnPhotoFolder. 관리자 폴더는 접근될 때만 | matched |
| isKnownPhoto_ | photo.ts, ensureOwnPhotoFolder. 관리자 폴더는 접근될 때만 | matched |
| getPhotoData | photo.ts, ensureOwnPhotoFolder. 관리자 폴더는 접근될 때만 | matched |
| thumbOf_ | photo.ts, ensureOwnPhotoFolder. 관리자 폴더는 접근될 때만 | matched |
| getPhotoThumb | photo.ts, ensureOwnPhotoFolder. 관리자 폴더는 접근될 때만 | matched |
| findRecordRow_ | saveRecords, saveOk, updateFault | matched |
| setRepairStatus0_ | saveRecords, saveOk, updateFault | matched |
| completeRecord0_ | saveRecords, saveOk, updateFault | matched |
| getDashboard0_ | loadSchool, writeMonth, Dash, OpsDash | matched |
| legalSchedule_ | saveLegal, uploadEvidence | matched |
| getAdminData0_ | loadSchool, writeMonth, Dash, OpsDash | matched |
| saveAdminSettings0_ | saveSettings, saveSchoolSettings | matched |
| saveLocation | school-data.ts, places-import.ts, facility PlacesAdmin | matched |
| removeLocation | school-data.ts, places-import.ts, facility PlacesAdmin | matched |
| replaceOwner | school-data.ts, places-import.ts, facility PlacesAdmin | matched |
| readLegal_ | saveLegal, uploadEvidence | matched |
| saveLegalRow | saveLegal, uploadEvidence | matched |
| uploadEvidence | saveLegal, uploadEvidence | matched |
| appFolder_ | photo.ts, ensureOwnPhotoFolder. 관리자 폴더는 접근될 때만 | matched |
| createMonthlyReport | src/lib/report.ts, pdf.ts, saveReportPdf | matched |
| menuCreateReport | src/lib/report.ts, pdf.ts, saveReportPdf | matched |
| buildDigestMail_ | 메일 없음. 사용 금지 배너, 처리현황, 미점검 안내문 복사, 긴급 알약 | replaced |
| promoteEtcItems | EtcPromote, school-data.ts saveMenu | added now |
| isExample_ | TypeScript 모듈과 google-rest.ts | replaced |
| testOn_ | saveRecords, saveOk, updateFault | matched |
| inRoster_ | people, NameGate, PIN hash | matched |
| previewOk_ | 시트 셀 미리보기 대신 사진 링크 | replaced |
| sendUrgentMail_ | 메일 없음. 사용 금지 배너, 처리현황, 미점검 안내문 복사, 긴급 알약 | replaced |
| getSs_ | school-data.ts 시트 읽기·헤더 | matched |
| cfgVer_ | Apps Script 캐시·트리거·스크립트 속성 | not applicable |
| bumpCfg_ | Apps Script 캐시·트리거·스크립트 속성 | not applicable |
| rowCacheable_ | Apps Script 캐시·트리거·스크립트 속성 | not applicable |
| readRowsC_ | Apps Script 캐시·트리거·스크립트 속성 | not applicable |
| getSettingsC_ | Apps Script 캐시·트리거·스크립트 속성 | not applicable |
| readRowsF_ | school-data.ts 시트 읽기·헤더 | matched |
| openKey_ | Apps Script 캐시·트리거·스크립트 속성 | not applicable |
| getOpenItems | loadSchool, writeMonth, Dash, OpsDash | matched |
| testRecs_ | saveRecords, saveOk, updateFault | matched |
| readRows_ | school-data.ts 시트 읽기·헤더 | matched |
| getSettings_ | saveSettings, saveSchoolSettings | matched |
| props5_ | Apps Script 캐시·트리거·스크립트 속성 | not applicable |
| withProps_ | Apps Script 캐시·트리거·스크립트 속성 | not applicable |
| c5_ | Apps Script 캐시·트리거·스크립트 속성 | not applicable |
| cget5_ | Apps Script 캐시·트리거·스크립트 속성 | not applicable |
| cput5_ | Apps Script 캐시·트리거·스크립트 속성 | not applicable |
| sheetKey_ | Apps Script 캐시·트리거·스크립트 속성 | not applicable |
| dataVer_ | Apps Script 캐시·트리거·스크립트 속성 | not applicable |
| bump_ | Apps Script 캐시·트리거·스크립트 속성 | not applicable |
| safeJson5_ | TypeScript 모듈과 google-rest.ts | replaced |
| cell5_ | TypeScript 모듈과 google-rest.ts | replaced |
| clip5_ | TypeScript 모듈과 google-rest.ts | replaced |
| nk_ | TypeScript 모듈과 google-rest.ts | replaced |
| me5_ | access.ts isSchoolOwner, assertAdmin | matched |
| owner5_ | access.ts isSchoolOwner, assertAdmin | matched |
| isOwner_ | access.ts isSchoolOwner, assertAdmin | matched |
| jget5_ | Apps Script 캐시·트리거·스크립트 속성 | not applicable |
| jset5_ | Apps Script 캐시·트리거·스크립트 속성 | not applicable |
| coStore_ | people.pinHash, unlockPin, savePeople. 세션 창은 관리자 모드 상태로 대체 | matched |
| coPins_ | people.pinHash, unlockPin, savePeople. 세션 창은 관리자 모드 상태로 대체 | matched |
| coWins_ | people.pinHash, unlockPin, savePeople. 세션 창은 관리자 모드 상태로 대체 | matched |
| coWinLeft_ | people.pinHash, unlockPin, savePeople. 세션 창은 관리자 모드 상태로 대체 | matched |
| coWinOpen_ | people.pinHash, unlockPin, savePeople. 세션 창은 관리자 모드 상태로 대체 | matched |
| coWinClose_ | people.pinHash, unlockPin, savePeople. 세션 창은 관리자 모드 상태로 대체 | matched |
| coHash_ | people.pinHash, unlockPin, savePeople. 세션 창은 관리자 모드 상태로 대체 | matched |
| initPinHash_ | people.pinHash, unlockPin, savePeople. 세션 창은 관리자 모드 상태로 대체 | matched |
| isInitPin_ | people.pinHash, unlockPin, savePeople. 세션 창은 관리자 모드 상태로 대체 | matched |
| hasPin_ | people.pinHash, unlockPin, savePeople. 세션 창은 관리자 모드 상태로 대체 | matched |
| adminWho_ | access.ts isSchoolOwner, assertAdmin | matched |
| isAdmin_ | access.ts isSchoolOwner, assertAdmin | matched |
| requireAdmin_ | access.ts isSchoolOwner, assertAdmin | matched |
| issueA_ | people.pinHash, unlockPin, savePeople. 세션 창은 관리자 모드 상태로 대체 | matched |
| secret_ | people.pinHash, unlockPin, savePeople. 세션 창은 관리자 모드 상태로 대체 | matched |
| sign_ | people.pinHash, unlockPin, savePeople. 세션 창은 관리자 모드 상태로 대체 | matched |
| tokOk_ | people.pinHash, unlockPin, savePeople. 세션 창은 관리자 모드 상태로 대체 | matched |
| enterAdmin_ | people.pinHash, unlockPin, savePeople. 세션 창은 관리자 모드 상태로 대체 | matched |
| coVerified_ | people.pinHash, unlockPin, savePeople. 세션 창은 관리자 모드 상태로 대체 | matched |
| coLogin_ | people.pinHash, unlockPin, savePeople. 세션 창은 관리자 모드 상태로 대체 | matched |
| coPinSet_ | people.pinHash, unlockPin, savePeople. 세션 창은 관리자 모드 상태로 대체 | matched |
| coPinSet0_ | people.pinHash, unlockPin, savePeople. 세션 창은 관리자 모드 상태로 대체 | matched |
| coList_ | people.pinHash, unlockPin, savePeople. 세션 창은 관리자 모드 상태로 대체 | matched |
| coSet_ | people.pinHash, unlockPin, savePeople. 세션 창은 관리자 모드 상태로 대체 | matched |
| coSet0_ | people.pinHash, unlockPin, savePeople. 세션 창은 관리자 모드 상태로 대체 | matched |
| coPinReset_ | people.pinHash, unlockPin, savePeople. 세션 창은 관리자 모드 상태로 대체 | matched |
| coPinReset0_ | people.pinHash, unlockPin, savePeople. 세션 창은 관리자 모드 상태로 대체 | matched |
| coMailOn_ | 메일 없음. 사용 금지 배너, 처리현황, 미점검 안내문 복사, 긴급 알약 | replaced |
| adminEmails_ | 메일 없음. 사용 금지 배너, 처리현황, 미점검 안내문 복사, 긴급 알약 | replaced |
| logSheet_ | appendAdminLog, 관리기록 | matched |
| logAdmin_ | appendAdminLog, 관리기록 | matched |
| opDetail_ | appendAdminLog, 관리기록 | matched |
| yearMode5_ | src/lib/format.ts, report.ts | matched |
| yearNum5_ | src/lib/format.ts, report.ts | matched |
| yearLabel5_ | src/lib/format.ts, report.ts | matched |
| yearRange5_ | src/lib/format.ts, report.ts | matched |
| schoolName_ | access.ts isSchoolOwner, assertAdmin | matched |
| setupDone_ | access.ts isSchoolOwner, assertAdmin | matched |
| saveSchool_ | saveSettings, saveSchoolSettings | matched |
| normCycle_ | src/lib/format.ts, report.ts | matched |
| ymdAdd_ | src/lib/format.ts, report.ts | matched |
| monthEnd_ | src/lib/format.ts, report.ts | matched |
| pad2_ | src/lib/format.ts, report.ts | matched |
| periodOf_ | src/lib/format.ts, report.ts | matched |
| lastChecks_ | src/lib/format.ts, report.ts | matched |
| placeStatus_ | src/lib/format.ts, report.ts | matched |
| myIds_ | school-data.ts, places-import.ts, facility PlacesAdmin | matched |
| getInitData | loadSchool, writeMonth, Dash, OpsDash | matched |
| getInitData1_ | loadSchool, writeMonth, Dash, OpsDash | matched |
| ensureSheetsV5_ | school-data.ts 시트 읽기·헤더 | matched |
| ensureCols_ | school-data.ts 시트 읽기·헤더 | matched |
| indexHtml_ | Next.js 정적 페이지와 첫 실행 SetupView, createSchoolBundle | replaced |
| doGetV5_ | Next.js 정적 페이지와 첫 실행 SetupView, createSchoolBundle | replaced |
| fx5_ | TypeScript 모듈과 google-rest.ts | replaced |
| addMonthsYmd_ | src/lib/format.ts, report.ts | matched |
| needName5_ | people, NameGate, PIN hash | matched |
| saveRecord | saveRecords, saveOk, updateFault | matched |
| needWho5_ | people, NameGate, PIN hash | matched |
| setRepairStatus | saveRecords, saveOk, updateFault | matched |
| completeRecord | saveRecords, saveOk, updateFault | matched |
| markMyLocationsOk | saveRecords, saveOk, updateFault | matched |
| getDashboard | loadSchool, writeMonth, Dash, OpsDash | matched |
| adminPart_ | loadSchool, writeMonth, Dash, OpsDash | matched |
| getAdminData | loadSchool, writeMonth, Dash, OpsDash | matched |
| saveAdminSettings | saveSettings, saveSchoolSettings | matched |
| saveAdminOps_ | saveSettings, saveSchoolSettings | matched |
| locSheet_ | school-data.ts 시트 읽기·헤더 | matched |
| freeTexts_ | school-data.ts, places-import.ts, facility PlacesAdmin | matched |
| placesData_ | school-data.ts, places-import.ts, facility PlacesAdmin | matched |
| peopleSheetAdd_ | school-data.ts, places-import.ts, facility PlacesAdmin | matched |
| emailOf_ | people, NameGate, PIN hash | matched |
| placeKey_ | school-data.ts, places-import.ts, facility PlacesAdmin | matched |
| cleanPlace_ | school-data.ts, places-import.ts, facility PlacesAdmin | matched |
| writePlace_ | school-data.ts, places-import.ts, facility PlacesAdmin | matched |
| nextLocId_ | school-data.ts, places-import.ts, facility PlacesAdmin | matched |
| placeSave_ | school-data.ts, places-import.ts, facility PlacesAdmin | matched |
| placeActive_ | school-data.ts, places-import.ts, facility PlacesAdmin | matched |
| promote_ | school-data.ts, places-import.ts, facility PlacesAdmin | matched |
| parsePlaces_ | school-data.ts, places-import.ts, facility PlacesAdmin | matched |
| placesDiff_ | school-data.ts, places-import.ts, facility PlacesAdmin | matched |
| placesTemplate_ | school-data.ts, places-import.ts, facility PlacesAdmin | matched |
| recStatus_ | saveRecords, saveOk, updateFault | matched |
| dash5_ | loadSchool, writeMonth, Dash, OpsDash | matched |
| normUrl_ | PWA 주소와 inviteUrl. script.google.com 정규화 없음 | replaced |
| pubUrl_ | PWA 주소와 inviteUrl. script.google.com 정규화 없음 | replaced |
| appUrl5_ | PWA 주소와 inviteUrl. script.google.com 정규화 없음 | replaced |
| pdfFolder5_ | src/lib/report.ts, pdf.ts, saveReportPdf | matched |
| report_ | src/lib/report.ts, pdf.ts, saveReportPdf | matched |
| fname5_ | TypeScript 모듈과 google-rest.ts | replaced |
| namePinStore_ | people, NameGate, PIN hash | matched |
| credMap_ | people, NameGate, PIN hash | matched |
| accepted_ | people, NameGate, PIN hash | matched |
| nameSig_ | people, NameGate, PIN hash | matched |
| verifiedName_ | people, NameGate, PIN hash | matched |
| requireName_ | people, NameGate, PIN hash | matched |
| verifyName_ | people, NameGate, PIN hash | matched |
| namePins_ | people, NameGate, PIN hash | matched |
| coLock5_ | people.pinHash, unlockPin, savePeople. 세션 창은 관리자 모드 상태로 대체 | matched |
| syncMonthSheet_ | loadSchool, writeMonth, Dash, OpsDash | matched |
| monthFlush_ | loadSchool, writeMonth, Dash, OpsDash | matched |
| pvKey_ | 시트 셀 미리보기 대신 사진 링크 | replaced |
| pvStash_ | 시트 셀 미리보기 대신 사진 링크 | replaced |
| pvList_ | 시트 셀 미리보기 대신 사진 링크 | replaced |
| pvMark_ | 시트 셀 미리보기 대신 사진 링크 | replaced |
| pvUnmark_ | 시트 셀 미리보기 대신 사진 링크 | replaced |
| previewFill_ | 시트 셀 미리보기 대신 사진 링크 | replaced |
| previewFlush_ | 시트 셀 미리보기 대신 사진 링크 | replaced |
| warmCache_ | Apps Script 캐시·트리거·스크립트 속성 | not applicable |
| warmTrigger_ | Apps Script 캐시·트리거·스크립트 속성 | not applicable |
| wrap5_ | TypeScript 모듈과 google-rest.ts | replaced |

## 메일과 트리거

매일 아침 digest, 긴급 메일, 점검일 알림은 Gmail을 보내지 않습니다. 같은 내용은 홈의 사용 금지 상자, 처리현황, 통계의 다가오는 점검, 관리 현황의 미점검 안내문 복사로 보여 줍니다. 시트 메뉴의 설치하기·onOpen, CacheService, 15분 워밍 트리거는 없습니다. 첫 학교 만들기와 GitHub Pages가 그 자리를 대신합니다.

