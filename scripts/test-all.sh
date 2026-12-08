#!/usr/bin/env bash
# زنجیرهٔ کامل تستها — با `npm test` اجرا می‌شود.
# state تمیز → سرور dev → همهٔ مجموعهها → جمع‌بندی (خروجی غیرصفر اگر هر مجموعهای شکست بخورد).
set -u
cd "$(dirname "$0")/.."

BASE=http://127.0.0.1:8787
SRV_LOG=/tmp/shared-canvas-test-server.log
SRV_PID=""
FAILED_SUITES=()
SUITE_COUNT=0

cleanup() {
  if [ -n "$SRV_PID" ]; then
    kill -- "-$SRV_PID" 2>/dev/null || kill "$SRV_PID" 2>/dev/null
    sleep 1
  fi
  # اگر چیزی روی پورت ماند (فرزند orphan)، با الگوی امن پاک شود — الگو داخل فایل است نه خط فرمان پوسته
  if curl -s -o /dev/null --max-time 2 "$BASE/api/health" 2>/dev/null; then
    pkill -f "wrangler dev" 2>/dev/null || true
  fi
}
trap cleanup EXIT

# شمارش شکستها از خروجی هر مجموعه (همهٔ قالبهای موجود)
count_fails() {
  python3 -c '
import re, sys
out = sys.stdin.read()
ms = re.findall(r"FAIL=(\d+)", out)
if ms:
    print(int(ms[-1])); sys.exit()
m = re.search(r"/ (\d+) FAIL", out)
if m:
    print(int(m.group(1))); sys.exit()
m = re.search(r"(\d+)/(\d+) PASS", out)
if m:
    print(int(m.group(2)) - int(m.group(1))); sys.exit()
print("")
'
}

run_suite() {
  local name="$1"; shift
  SUITE_COUNT=$((SUITE_COUNT + 1))
  echo ""
  echo "════ $name ════"
  local out rc fails
  out="$("$@" 2>&1)"
  rc=$?
  echo "$out" | grep -E "RESULT|نتیجه|PASS|FAIL|DONE" | tail -6
  fails="$(printf '%s' "$out" | count_fails)"
  if [ -z "$fails" ]; then
    # مجموعههای بدون شمارندهٔ استاندارد: فقط کد خروجی ملاک است
    [ "$rc" -eq 0 ] && fails=0 || fails=1
  elif [ "$rc" -ne 0 ] && [ "$fails" -eq 0 ]; then
    fails=1
  fi
  if [ "$fails" -ne 0 ]; then
    FAILED_SUITES+=("$name ($fails)")
    echo ">>> شکست: $name — $fails"
  fi
}

echo "════════ زنجیرهٔ کامل تست shared-canvas ════════"

# ۰) پورت نباید از قبل اشغال باشد (سرور کهنه = نتیجهٔ کهنه)
if curl -s -o /dev/null --max-time 2 "$BASE/api/health" 2>/dev/null; then
  echo "خطا: پورت 8787 سرویس دارد. سرور dev دیگری را اول متوقف کنید." >&2
  exit 2
fi

# ۱) state تمیز (پروتکل مصوب قبل از زنجیرهٔ کامل)
rm -rf .wrangler/state

# ۲) سرور dev در پس‌زمینه (گروه فرایندی برای پاکسازی کامل)
setsid npx wrangler dev >"$SRV_LOG" 2>&1 &
SRV_PID=$!
up=0
for _ in $(seq 1 60); do
  if curl -s -o /dev/null --max-time 2 "$BASE/api/health" 2>/dev/null; then up=1; break; fi
  sleep 1
done
if [ "$up" -ne 1 ]; then
  echo "خطا: سرور dev بالا نیامد. لاگ:" >&2
  tail -20 "$SRV_LOG" >&2
  exit 2
fi
echo "سرور dev آماده است (PID $SRV_PID)"

# ۳) مجموعهها — ترتیب مصوب
run_suite "unit (step7-unit)"   node .test-step7-unit.mjs
run_suite "step4 (پروژه/شناسنامه)" bash .test-step4.sh
run_suite "step6 (WS)"          node .test-step6-ws.mjs
run_suite "step5 (بوم)"         node .test-step5-canvas.mjs
run_suite "step41 (اتاق زنده)"  node .test-step41-ws.mjs
run_suite "step7 (چت/تاریخچه)"  node .test-step7.mjs
run_suite "step8 (جستجو/PWA/نصب)" node .test-step8.mjs
run_suite "scenarios (مرورگر)"  node docs/audit/run-scenarios.mjs

# ۴) راستی‌آزمایی معیارهای سناریو از روی نتیجه (خود runner فقط میسنجد، قضاوت نمیکند)
SUITE_COUNT=$((SUITE_COUNT + 1))
echo ""
echo "════ scenarios-validator (axe/CLS/overflow) ════"
if python3 - <<'PY'
import json, sys
d = json.load(open('docs/audit/scenarios-result.json'))
problems = []
for page, v in (d.get('axe') or {}).items():
    if v:
        problems.append(f'axe: {len(v)} violation(s) on {page}')
for page, v in (d.get('overflow') or {}).items():
    bad = v.get('overflow') if isinstance(v, dict) else v is True
    if bad:
        problems.append(f'overflow on {page}')
for page, v in (d.get('cls') or {}).items():
    c = v.get('cls') if isinstance(v, dict) else v
    if isinstance(c, (int, float)) and c > 0.1:
        problems.append(f'CLS {c} > 0.1 on {page}')
for p in problems:
    print('  FAIL:', p)
print(f'  نتیجه: {len(problems)} مشکل')
sys.exit(1 if problems else 0)
PY
then
  echo "  scenarios-validator: PASS"
else
  FAILED_SUITES+=("scenarios-validator")
  echo ">>> شکست: scenarios-validator"
fi

# ۵) جمع‌بندی
echo ""
echo "════════ جمع‌بندی ════════"
echo "مجموعهها: $SUITE_COUNT"
if [ "${#FAILED_SUITES[@]}" -eq 0 ]; then
  echo "همه سبز ✓"
  exit 0
fi
echo "شکستها (${#FAILED_SUITES[@]}):"
for s in "${FAILED_SUITES[@]}"; do echo "  - $s"; done
exit 1
