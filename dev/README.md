# 시험 도구

모두 AI를 부르지 않는다(돈이 들지 않음). 명령은 저장소 맨 위 폴더에서, 윈도우 PowerShell 기준.

## 1. 늘 돌리는 검사 (설치 없음, 10초쯤)

```
node dev/check.mjs
```

자바스크립트 문법, 화면 파일끼리 이름이 겹치는지, JSON, HTML id, 서버 셀프테스트, 공개하면 안 되는 값, `AGENTS.md` 크기를 본다.

## 2. 저장해 둔 판서와 교재 답을 브라우저로 보기 (설치 없음)

새 터미널에서 켠다. 끄려면 Ctrl+C.

```
$env:TUTOR_DEV="1"; $env:TUTOR_NO_CLOUD="1"; $env:ANTHROPIC_API_KEY=""; $env:DASHSCOPE_API_KEY=""; $env:GEMINI_API_KEY=""; $env:GEMINI_FREE_API_KEY=""; $env:PORT="8799"; node server.mjs
```

- **칠판**: `http://localhost:8799/#replay=이름`
  | 이름 | 볼 것 |
  |---|---|
  | `cubic` | 수업 지도, 증감표, 그래프 |
  | `trig` | 그래프 여러 개와 표 (말이 없는 판서) |
  | `cubic-ratio` | 그래프 위에 순서대로 덧그리기 |
  | `incircle` | 삼각형과 내접원, 보조선·직각·길이 |
  | `point-quad` | 분필로 짚어 가며 설명하기, 배속 |
  | `secant` | 점에서 축까지 내린 실선, 축 아래 이름(a, a+h)과 간격 h |
  | `seven` | 선생님 판서 7가지: 값 읽는 길, 증가·감소 화살표, 옮기는 가로선, 결론 잇기, 표 색, 겹쳐 그리기, 빗금·물결선 |
  | `graph-note` | 그래프에 선을 더 그을 때 먼저 쓴 메모가 비켜 가는지 |
  | `problem` | 문제를 맨 위에 띄우고 그 위에 밑줄·메모·정답 체크, 쪽을 넘겨도 남는지, 휴대폰 폭에서 접히는지 |
  | `broken` | 일부러 틀리게 쓴 식과 그림이 멀쩡하게 고쳐지는지 |
- **교재**: 사이드바 '교재 · 문제집' → 교재 추가에서 `dev/test-images/workbook-figures.pdf`를 열고, 질문에 `#wb-parabola`나 `#wb-point`(둘 다 1번 포물선, 뒤엣것은 짚어 가며 설명), `#wb-triangle`(2번 이등변삼각형) 중 하나를 적어 보낸다. 미리 써 둔 답이 그 쪽에 필기된다.
- **교재 첨삭(빨간펜) 순서**: `dev/test-images/workbook-exam.png`를 열고 모드에서 '첨삭'을 고른 뒤 `#wb-exam`(3번: 구하는 것 → 조건마다 표시와 메모 → 풀이 → ③ 체크)이나 `#wb-bogi`(4번: ㄱㄴㄷ에 ✓✕, ④ 체크). `workbook-two.pdf`의 2쪽에서 `#wb-two`(5번): 풀이가 빨간 메모 "구할 값 a"에 겹치지 않고 문제 바로 밑 자기 칸에 있는지. 표시가 그 말을 할 때 하나씩 나오는지, 네모와 동그라미가 글자를 빼먹지 않는지 본다.
- 폰 모양은 브라우저 개발자 도구(F12)의 기기 화면으로 폭 390 · 820 · 1280을 본다.

새 판서를 저장하려면 명령을 한 줄에 하나씩 `dev/replays/이름.ndjson`에 적는다(명령 설명은 `server.mjs`의 `SYSTEM`). **진짜 수업 내용은 넣지 않는다.**

## 3. 화면 흉내 시험 (처음 한 번 설치, 1분쯤)

진짜 `index.html`과 모든 화면 코드를 가짜 화면(jsdom)에서 돌리고 시간·AI·목소리는 가짜로 만든다. 강의, 과외, 교재, 다시 재생, 배속, 소리 끄기, 멈추기, 쪽 넘기기, 폭 1280·820·390에서 칠판과 자막이 제대로 움직이는지 본다.

```
cd dev/screen
npm install          # 처음 한 번. 하기 전에 사용자에게 물어볼 것. Node 20.19 이상
node run.cjs         # 모두
node bigboard.cjs "배속"      # 이름에 '배속'이 든 시험만
```

- 꾸러미 셋(`jsdom`, `katex`, `fake-indexeddb`)은 `dev/screen/node_modules`에만 깔리고 GitHub와 라이브에는 올라가지 않는다. 사이트 자체는 쓰지 않는다.
- 새 시험은 `bigboard.cjs`나 `lessons.cjs`의 `test('이름', async () => …)`를 본떠 적는다. `page.cjs`의 `page({ turn, wb, W, H, prefs })`에서 `turn`이 가짜 AI의 답이다(`[기다릴 ms, 명령]`의 목록, 끝은 `null`).
- **못 보는 것**: 진짜 모양, 글꼴, 움직임의 부드러움, 소리, 펜의 느낌. 그것은 2번이나 라이브에서 눈으로 본다.

## 4. 시험용 그림 (`dev/test-images/`)

모두 직접 만든 것이라 공개해도 된다. 진짜 AI로 시험할 때(돈이 드니 사용자가 허락한 때만) 수업에 올려 쓴다.

| 파일 | 문제 | 맞는 답 | 볼 것 |
|---|---|---|---|
| `triangle.jpg` | 세 변 13·14·15인 삼각형의 넓이 | 84 | 사진 속 그림 위 표시가 변과 꼭짓점에 딱 맞는지 |
| `cuboid-dashed.jpg` | 모서리 3·4·12인 직육면체의 대각선 CE | 13 | 점선끼리만 만나는 꼭짓점 E를 찾는지 |
| `area-problem.png` | y=x²과 y=2x+3 사이 넓이 S의 3배 | 32 (③) | 글 문제 읽기, 그래프와 넓이 색칠 |
| `wrong-solution.png` | 2x²−5x−3<0을 틀리게 푼 풀이 | −1/2<x<3 | 셋째 줄의 잘못을 짚고 정답을 바로 말하지 않는지 |
| `workbook-figures.pdf` | 1번 포물선, 2번 이등변삼각형(10·10·12) | 꼭짓점 (2, −1)과 x절편 1·3 / 넓이 48 | 인쇄된 그림 위 표시 |
| `workbook-two.pdf` | 직접 지은 두 단 문제집 2쪽: 5번 질량 2kg·힘 10N의 가속도 | 5 m/s² | 메모와 풀이가 안 겹치는지, 옆 문제 칸으로 안 넘어가는지 |
| `workbook-exam.png` | 시험지 모양 두 단: 3번 이차함수의 f(5), 4번 ㄱㄴㄷ | 8 (③) / ㄱ, ㄷ (④) | 문제 위 손풀이 순서, 좁은 단의 빈자리 쓰기 |

어려운 문제는 한국교육과정평가원이 공개한 2027학년도 수능 수학(홀수형)으로 견줬다: 공통 21번 135, 공통 22번 98, 미적분 29번 12, 미적분 30번 75, 확률과 통계 30번 15, 기하 30번 223. 문제 그림은 저작권이 있어 저장소에 넣지 않는다.

## 5. 바깥 프로그램의 버전 올리기

`index.html`과 `admin.html`이 `cdn.jsdelivr.net`에서 받는 프로그램(KaTeX, pdf.js, 수파베이스)은 버전과 파일 지문(`integrity`)을 함께 적는다. 버전만 바꾸면 브라우저가 그 파일을 쓰지 않는다. npm에서 받은 같은 파일로 새 지문을 만들어 함께 바꾼다.

```
node -e "const c=require('crypto'),f=require('fs');console.log('sha384-'+c.createHash('sha384').update(f.readFileSync(process.argv[1])).digest('base64'))" 받은파일.js
```
