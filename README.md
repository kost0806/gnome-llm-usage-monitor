# AI Usage — GNOME Shell extension

Ubuntu 상단바에 Claude Enterprise 사용 금액과 Codex 크레딧 사용률을 채움 캡슐로 상시 표시합니다. 5분마다 갱신하며, 클릭하면 금액·크레딧 상세, 기댓값 대비 페이스, 일평균, 한도 추이(사용량·한도 그래프와 월말 필요 한도)와 새로고침 메뉴가 열립니다.

```
[✳ (██10%      )  ◎ (█2%        )]
```

- 캡슐 채움 = 사용률. 75% 이상 노랑, 95% 이상 빨강. 오류 시 마지막 값을 반투명으로 유지.
- 페이스: 주기는 매월 1일 초기화 기준 달력 월. 기댓값 = 경과일(오늘 포함) ÷ 그달 일수, 막대 위 눈금으로 표시. 사용률이 기댓값보다 높으면 `N%p 초과`(노랑), 아니면 `N%p 여유`. 일평균 = 사용량 ÷ 경과일.
- 한도 추이: AI 하나의 이번 달 누적 사용량(파랑)과 한도(주황)를 한 그래프에 그립니다. 한도는 계단형이라 증액한 날이 보이고, 오늘 이후 한도는 흐리게 이어집니다. 점선은 지금까지의 일평균으로 계속 쓸 때의 월말 예상 사용량입니다. x축에는 `1일`과 말일 외에 한도에 닿는 날(노란 점)의 날짜가 점 바로 아래 노란 글자로 표시됩니다. 그 날짜가 `1일`이나 말일과 겹칠 만큼 가까우면 끝 쪽 라벨을 숨깁니다. 그래프 아래에는
  - `월말 예상 필요 한도`: 월말 예상 사용량(= 일평균 × 그달 일수)을 달러·크레딧 단위로 올림
  - `현재 한도 $250 · $226 증액 필요`(노랑) 또는 `… · $87 여유`
  - 지금 속도로 현재 한도가 바닥나는 날(그래프의 노란 점) — 이미 넘었으면 `현재 한도 도달`, 남으면 `월말까지 현재 한도로 충분`
  - 이번 달 한도 변경 내역(`이번 달 한도 $150 → $250 · 변경 2회`, 변경이 없으면 `사용·한도 이력`). 이 줄을 누르면 사용·한도 이력 창이 열립니다.
- 사용·한도 이력 창: 한 달의 기록을 하루 한 줄(최신순)로 보여 줍니다. 열은 날짜, 누적 사용, 일 사용, 한도, 사용률, 한도 변경입니다. 한도가 바뀐 날은 행에 색을 깔고 `증액 +$100`/`감액 -$50` 배지를 붙입니다(그달 첫 기록은 앞 달 마지막 한도와 비교). 기록이 빈 날은 `기록 없음`으로 나오고, 그 사용량은 다음 기록일의 일 사용에 `2일분`처럼 합쳐집니다. 위쪽에는 AI 전환(둘 이상일 때), 보관 중인 달 사이를 오가는 `‹ ›`, 누적 사용·일 평균·현재 한도·한도 증액 요약이 있습니다. 하루에 한 점만 저장하므로 같은 날 여러 번 바꾼 한도는 마지막 값만 남고, 바꾼 시각은 알 수 없습니다.
- 기록: 조회에 성공할 때마다 켜져 있는 AI 모두의 사용량·한도를 `~/.local/state/ai-usage/history.json`에 하루 한 점(그날 마지막 값)으로 저장하고, 최근 3개월만 남깁니다. 설치 전이나 컴퓨터가 꺼져 있던 날은 점이 없어 앞뒤를 직선으로 잇고(월초는 0에서 시작), 한도 변경 내역은 기록을 시작한 뒤부터 보입니다.

### 설정

메뉴의 `설정` 하위 메뉴에 세 항목이 있습니다. 터미널에서는 `gsettings --schemadir ~/.local/share/gnome-shell/extensions/ai-usage@local/schemas set org.gnome.shell.extensions.ai-usage <키> <값>`.

- 표시할 AI (`enabled-providers`, 예: `"['claude']"`): Claude / Codex를 켜고 끕니다. 끈 AI는 상단바·메뉴에서 사라지고 조회도 하지 않습니다(Codex를 끄면 `codex app-server`도 종료). 마지막 하나는 끌 수 없습니다.
- 한도 추이 대상 (`trend-provider`, `claude` | `codex`, 기본 Claude): 한도 추이 블록이 따라갈 AI. 대상 AI를 끄면 켜져 있는 AI를 따라가고, 하나만 켜 두면 이 항목은 숨깁니다.
- 표시 방식 (`display-mode`, `usage` | `remaining`, 기본 사용률): 상단바 캡슐과 메뉴의 AI별 블록을 무엇으로 보일지.
  - 사용률: 지금까지 쓴 비율(`10%`). 캡슐·막대는 쓴 만큼 채움.
  - 남은 크레딧: 한도에서 남은 양. 캡슐은 내림한 정수(`$209`, `5754`, 1만 이상은 `12.3k`), 메뉴는 `$209.60 / $233.00 남음`. 캡슐·막대는 남은 비율만큼 채우고(배터리처럼 줄어듦), 기댓값 눈금도 남은 비율 위치로 옮겨집니다. 페이스 줄은 AI 단위로 바뀝니다: `기댓값 $180.39 · $29.21 여유`(Claude), `기댓값 4548 · 1206 여유`(Codex). 기댓값 = 한도를 한 달에 고르게 썼을 때 지금 남아 있어야 할 양, 여유/초과 = 실제 남은 양과의 차이. 색은 두 방식 모두 사용률 기준(75% 이상 노랑, 95% 이상 빨강)이고, 한도를 넘으면 음수(`-$7`)로 보입니다. 한도 추이 블록은 방식과 관계없이 사용량 기준입니다.

- 대상: GNOME Shell 50 (Ubuntu 26.04, Wayland). 다른 버전이면 `ai-usage@local/metadata.json`의 `shell-version`을 `gnome-shell --version` 메이저 값으로 바꾸세요.
- Claude: Claude Code 로그인 토큰(`~/.claude/.credentials.json`)으로 `api.anthropic.com/api/oauth/usage` 조회. Admin 키 불필요.
- Codex: 확장이 `codex app-server`를 자식 프로세스로 띄워 `account/rateLimits/read` 조회.
- 프록시: Codex는 GNOME Shell의 환경 변수를 물려받아 그 프록시를 씁니다. Claude 조회도 같은 길로 가도록, GNOME Shell 환경에 `https_proxy` / `HTTPS_PROXY` / `all_proxy` / `ALL_PROXY`(이 순서)가 있으면 그 프록시와 `no_proxy`를 쓰고, 없을 때만 GNOME 설정 → 네트워크 프록시를 따릅니다. 환경 변수는 `/etc/environment`나 `~/.config/environment.d/*.conf`에 두고 다시 로그인해야 GNOME Shell에 들어갑니다(`~/.bashrc`는 터미널에만 적용). 연결 실패 원인은 `journalctl -f -o cat /usr/bin/gnome-shell`의 `ai-usage: claude request failed:` 줄에 남습니다.

## 설치

릴리즈 zip:

```sh
gnome-extensions install --force ai-usage@local-<버전>.shell-extension.zip
# 로그아웃 → 로그인 후
gnome-extensions enable ai-usage@local
```

소스에서 (심볼릭 링크, 코드 수정 후 재로그인만 하면 반영. 설정 스키마 컴파일에 `glib-compile-schemas` 필요 — Ubuntu 기본 포함):

```sh
./install.sh
```

개발 중 테스트: `dbus-run-session gnome-shell --devkit --wayland` · 로그: `journalctl -f -o cat /usr/bin/gnome-shell`

## 상태 표시

| 상태 | 표시 |
| --- | --- |
| 0–74% | 기본 색 |
| 75–94% | 노랑 `#f5c26b` |
| 95% 이상 | 빨강 `#ff8a7a` |
| 첫 로딩 | `…` |
| 오류 | 마지막 값을 50% 투명도로 유지 (값이 없으면 `—`), 메뉴에 원인 표시 |

## 응답 필드 매핑

| 공급자 | 필드 |
| --- | --- |
| Claude | `spend.used` / `spend.limit` (`amount_minor`, `exponent`) → 없으면 `extra_usage.used_credits` / `monthly_limit` |
| Codex | `rateLimits.individualLimit.{used, limit, resetsAt}` → 없으면 `rateLimitsByLimitId.codex.individualLimit` |

> 2026-10-01 기준 실제 응답으로 확인한 것은 Max(Claude) / Plus(Codex) 계정뿐입니다. 두 계정 모두 한도 필드가 `null`이었고, Enterprise에서 값이 채워진 형태는 스키마로만 확인했습니다. Enterprise 계정에서 메뉴에 "정보 없음"이 뜨면 `lib/claude.js`, `lib/codex.js` 상단 주석의 방법으로 응답을 확인해 `lib/parse.js`를 조정하세요.

## 개발

```sh
npm test        # 순수 모듈 단위 테스트 (format / pace / parse / codexPath / providers / forecast / history / historyTable)
npm run check   # GJS 모듈 문법 검사
./scripts/pack.sh 1.0.0   # dist/ai-usage@local-1.0.0.shell-extension.zip
```

릴리즈: `git tag v1.0.0 && git push origin v1.0.0` → GitHub Actions가 테스트 후 zip을 릴리즈에 첨부합니다.

디자인 시안: claude.ai/design 프로젝트 "Claude와 Codex 사용량 모니터" (`AI Usage Extension.dc.html`, `IMPLEMENTATION.md`).
