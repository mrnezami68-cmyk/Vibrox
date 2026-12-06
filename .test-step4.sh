#!/usr/bin/env bash
set -u
BASE=http://127.0.0.1:8787
PASS=0; FAIL=0
ok()  { PASS=$((PASS+1)); echo "  PASS: $1"; }
bad() { FAIL=$((FAIL+1)); echo "  FAIL: $1"; }
check() { # $1=desc $2=expected $3=actual
  if [ "$2" = "$3" ]; then ok "$1"; else bad "$1 (expected=$2 got=$3)"; fi
}
jqget() { python3 -c "import sys,json; d=json.load(sys.stdin); print(eval(sys.argv[1], {}, {'d': d}))" "$1" 2>/dev/null || echo ""; }

echo "=== Setup owner ==="
curl -s -H "Origin: $BASE" -c /tmp/c_owner.txt -H 'Content-Type: application/json' -X POST "$BASE/api/auth/setup" \
  -d '{"name":"مالک پروژه","email":"owner@test.local","password":"owner-pass-123"}' > /tmp/r_setup.json
OWNER_ID=$(jqget "d['user']['id']" < /tmp/r_setup.json)
check "setup owner" "ok" "$(jqget "d.get('ok') and 'ok' or 'no'" < /tmp/r_setup.json)"

echo "=== دعوت کاربر دوم و پذیرش ==="
curl -s -H "Origin: $BASE" -b /tmp/c_owner.txt -c /tmp/c_owner.txt -H 'Content-Type: application/json' -X POST "$BASE/api/admin/invites" \
  -d '{"email":"member@test.local"}' > /tmp/r_invite.json
TOKEN=$(python3 -c "import sys,json; print(json.load(open('/tmp/r_invite.json'))['url'].rsplit('/',1)[-1])")
curl -s -H "Origin: $BASE" -c /tmp/c_member.txt -H 'Content-Type: application/json' -X POST "$BASE/api/auth/register" \
  -d "{\"token\":\"$TOKEN\",\"name\":\"عضو پروژه\",\"email\":\"member@test.local\",\"password\":\"member-pass-123\"}" > /tmp/r_member.json
MEMBER_ID=$(jqget "d['user']['id']" < /tmp/r_member.json)
check "accept invite" "ok" "$(jqget "d.get('ok') and 'ok' or 'no'" < /tmp/r_member.json)"

echo "=== ساخت پروژه با شناسنامه (ددلاین ۱۰ روزه) ==="
DEADLINE=$(python3 -c "import datetime; print((datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(days=10)).strftime('%Y-%m-%dT%H:%M:%S.000Z'))")
curl -s -H "Origin: $BASE" -b /tmp/c_owner.txt -H 'Content-Type: application/json' -X POST "$BASE/api/projects" \
  -d "{\"name\":\"پروژه آزمون\",\"description\":\"توضیح\",\"goals\":\"هدف اصلی\",\"need\":\"نیاز بازار\",\"advantage\":\"مزیت رقابتی\",\"market\":\"بازار هدف\",\"challenges\":\"چالش‌ها\",\"risks\":\"ریسک‌ها\",\"deadlineAt\":\"$DEADLINE\",\"costEstimateAmount\":1500000000,\"costCurrency\":\"تومان\",\"costNote\":\"برآورد اولیه\"}" > /tmp/r_proj.json
PROJ=$(jqget "d['project']['id']" < /tmp/r_proj.json)
check "create project" "ok" "$(jqget "d.get('ok') and 'ok' or 'no'" < /tmp/r_proj.json)"
check "progress 0" "0" "$(jqget "d['project']['progress']" < /tmp/r_proj.json)"
check "passport goals" "هدف اصلی" "$(jqget "d['project']['passport']['goals']" < /tmp/r_proj.json)"

echo "=== غیرعضو نمی‌بیند (404) ==="
curl -s -H "Origin: $BASE" -b /tmp/c_member.txt "$BASE/api/projects/$PROJ" > /tmp/r_404.json
check "non-member 404" "not_found" "$(jqget "d.get('error','')" < /tmp/r_404.json)"

echo "=== افزودن عضو به پروژه ==="
curl -s -H "Origin: $BASE" -b /tmp/c_owner.txt -H 'Content-Type: application/json' -X POST "$BASE/api/projects/$PROJ/members" \
  -d "{\"userId\":\"$MEMBER_ID\",\"role\":\"member\"}" > /tmp/r_addm.json
check "add member" "2" "$(jqget "len(d['members'])" < /tmp/r_addm.json)"

echo "=== عضو عادی نمی‌تواند عضو اضافه کند (403) ==="
curl -s -H "Origin: $BASE" -b /tmp/c_member.txt -H 'Content-Type: application/json' -X POST "$BASE/api/projects/$PROJ/members" \
  -d "{\"userId\":\"$OWNER_ID\",\"role\":\"member\"}" > /tmp/r_403m.json
check "member add 403" "forbidden" "$(jqget "d.get('error','')" < /tmp/r_403m.json)"

echo "=== مالک ۴ فاز مستقیم می‌سازد ==="
for i in 1 2 3 4; do
  curl -s -H "Origin: $BASE" -b /tmp/c_owner.txt -H 'Content-Type: application/json' -X POST "$BASE/api/projects/$PROJ/phases" \
    -d "{\"title\":\"فاز $i\",\"goals\":\"اهداف فاز $i\",\"estimatedDays\":$((i*5)),\"status\":\"planned\"}" > /tmp/r_phase$i.json
done
curl -s -H "Origin: $BASE" -b /tmp/c_owner.txt "$BASE/api/projects/$PROJ/phases" > /tmp/r_phases.json
check "4 phases" "4" "$(jqget "len(d['phases'])" < /tmp/r_phases.json)"
PHASE1=$(jqget "d['phases'][0]['id']" < /tmp/r_phases.json)
PHASE2=$(jqget "d['phases'][1]['id']" < /tmp/r_phases.json)

echo "=== یک فاز done توسط مالک → پیشرفت ۲۵٪ ==="
curl -s -H "Origin: $BASE" -b /tmp/c_owner.txt -H 'Content-Type: application/json' -X PUT "$BASE/api/projects/$PROJ/phases/$PHASE1" \
  -d '{"status":"done"}' > /tmp/r_done.json
curl -s -H "Origin: $BASE" -b /tmp/c_owner.txt "$BASE/api/projects/$PROJ" > /tmp/r_p2.json
check "progress 25" "25" "$(jqget "d['project']['progress']" < /tmp/r_p2.json)"

echo "=== عضو عادی: پیشنهاد ساخت فاز (مستقیم اعمال نمی‌شود) ==="
curl -s -H "Origin: $BASE" -b /tmp/c_member.txt -H 'Content-Type: application/json' -X POST "$BASE/api/projects/$PROJ/phases" \
  -d '{"title":"فاز پیشنهادی عضو","goals":"هدف پیشنهادی"}' > /tmp/r_prop.json
check "pending create" "True" "$(jqget "str(d.get('pending'))" < /tmp/r_prop.json)"
PROP1=$(jqget "d.get('proposalId','')" < /tmp/r_prop.json)
curl -s -H "Origin: $BASE" -b /tmp/c_owner.txt "$BASE/api/projects/$PROJ/phases" > /tmp/r_phases2.json
check "still 4 phases" "4" "$(jqget "len(d['phases'])" < /tmp/r_phases2.json)"

echo "=== مالک پیشنهاد را تأیید می‌کند ==="
curl -s -H "Origin: $BASE" -b /tmp/c_owner.txt -H 'Content-Type: application/json' -X POST "$BASE/api/projects/$PROJ/proposals/$PROP1/approve" -d '{}' > /tmp/r_app.json
curl -s -H "Origin: $BASE" -b /tmp/c_owner.txt "$BASE/api/projects/$PROJ/phases" > /tmp/r_phases3.json
check "now 5 phases" "5" "$(jqget "len(d['phases'])" < /tmp/r_phases3.json)"

echo "=== عضو عادی: پیشنهاد ویرایش + رد مالک ==="
curl -s -H "Origin: $BASE" -b /tmp/c_member.txt -H 'Content-Type: application/json' -X PUT "$BASE/api/projects/$PROJ/phases/$PHASE2" \
  -d '{"title":"عنوان تغییریافته"}' > /tmp/r_prop2.json
PROP2=$(jqget "d.get('proposalId','')" < /tmp/r_prop2.json)
curl -s -H "Origin: $BASE" -b /tmp/c_owner.txt -H 'Content-Type: application/json' -X POST "$BASE/api/projects/$PROJ/proposals/$PROP2/reject" \
  -d '{"reason":"فعلاً نه"}' > /tmp/r_rej.json
curl -s -H "Origin: $BASE" -b /tmp/c_owner.txt "$BASE/api/projects/$PROJ/phases" > /tmp/r_phases4.json
T2=$(jqget "[p['title'] for p in d['phases'] if p['id']=='$PHASE2'][0]" < /tmp/r_phases4.json)
check "title unchanged" "فاز 2" "$T2"

echo "=== تگ: ساخت توسط عضو + تگ‌زدن + ویرایش فقط مالک ==="
curl -s -H "Origin: $BASE" -b /tmp/c_member.txt -H 'Content-Type: application/json' -X POST "$BASE/api/projects/$PROJ/tags" \
  -d '{"name":"فوری"}' > /tmp/r_tag.json
TAG1=$(jqget "d['tag']['id']" < /tmp/r_tag.json)
check "member creates tag" "فوری" "$(jqget "d['tag']['name']" < /tmp/r_tag.json)"
curl -s -H "Origin: $BASE" -b /tmp/c_member.txt -H 'Content-Type: application/json' -X POST "$BASE/api/projects/$PROJ/phases/$PHASE1/tags" \
  -d "{\"tagId\":\"$TAG1\"}" > /tmp/r_atag.json
check "assign tag" "1" "$(jqget "len(d['tagIds'])" < /tmp/r_atag.json)"
curl -s -H "Origin: $BASE" -b /tmp/c_member.txt -H 'Content-Type: application/json' -X PUT "$BASE/api/projects/$PROJ/tags/$TAG1" \
  -d '{"name":"جدید"}' > /tmp/r_tag403.json
check "member edit tag 403" "forbidden" "$(jqget "d.get('error','')" < /tmp/r_tag403.json)"

echo "=== لینک خارجی روی فاز (مالک مستقیم) ==="
curl -s -H "Origin: $BASE" -b /tmp/c_owner.txt -H 'Content-Type: application/json' -X PUT "$BASE/api/projects/$PROJ/phases/$PHASE1" \
  -d '{"links":[{"title":"گیت‌هاب","url":"https://github.com/example/repo"}]}' > /tmp/r_link.json
check "link saved" "گیت‌هاب" "$(jqget "d['phase']['links'][0]['title']" < /tmp/r_link.json)"

echo "=== فایل MD: آپلود عضو + دانلود + بزرگ رد می‌شود ==="
printf '# سند فاز\n\nمحتوای تست فایل MD.\n' > /tmp/phase-doc.md
curl -s -H "Origin: $BASE" -b /tmp/c_member.txt -F "file=@/tmp/phase-doc.md;type=text/markdown" "$BASE/api/projects/$PROJ/phases/$PHASE1/files" > /tmp/r_file.json
check "upload ok" "ok" "$(jqget "d.get('ok') and 'ok' or 'no'" < /tmp/r_file.json)"
FILE1=$(jqget "d['file']['id']" < /tmp/r_file.json)
DL=$(curl -s -H "Origin: $BASE" -b /tmp/c_owner.txt "$BASE/api/projects/$PROJ/phases/$PHASE1/files/$FILE1/download")
case "$DL" in *"محتوای تست فایل MD"*) ok "download content";; *) bad "download content";; esac
python3 -c "open('/tmp/big.md','w').write('# x\n' + 'a'*1100000)"
curl -s -H "Origin: $BASE" -b /tmp/c_member.txt -F "file=@/tmp/big.md;type=text/markdown" "$BASE/api/projects/$PROJ/phases/$PHASE1/files" > /tmp/r_big.json
check "big file rejected" "file_too_large" "$(jqget "d.get('error','')" < /tmp/r_big.json)"

echo "=== چت پروژه و چت فاز جدا هستند ==="
curl -s -H "Origin: $BASE" -b /tmp/c_owner.txt -H 'Content-Type: application/json' -X POST "$BASE/api/projects/$PROJ/messages" \
  -d '{"body":"پیام کلی پروژه"}' > /tmp/r_msg1.json
curl -s -H "Origin: $BASE" -b /tmp/c_member.txt -H 'Content-Type: application/json' -X POST "$BASE/api/projects/$PROJ/messages" \
  -d "{\"body\":\"پیام داخل فاز اول\",\"phaseId\":\"$PHASE1\"}" > /tmp/r_msg2.json
MSG_PHASE=$(jqget "d['message']['id']" < /tmp/r_msg2.json)
curl -s -H "Origin: $BASE" -b /tmp/c_owner.txt "$BASE/api/projects/$PROJ/messages" > /tmp/r_chat_all.json
check "project chat has 1" "1" "$(jqget "len(d['messages'])" < /tmp/r_chat_all.json)"
curl -s -H "Origin: $BASE" -b /tmp/c_owner.txt "$BASE/api/projects/$PROJ/messages?phaseId=$PHASE1" > /tmp/r_chat_phase.json
check "phase chat has 1" "1" "$(jqget "len(d['messages'])" < /tmp/r_chat_phase.json)"

echo "=== حذف پیام: عضو عادی 403، مالک موفق (حذف نرم) ==="
curl -s -H "Origin: $BASE" -b /tmp/c_member.txt -X DELETE "$BASE/api/projects/$PROJ/messages/$MSG_PHASE" > /tmp/r_del403.json
check "member delete msg 403" "forbidden" "$(jqget "d.get('error','')" < /tmp/r_del403.json)"
curl -s -H "Origin: $BASE" -b /tmp/c_owner.txt -X DELETE "$BASE/api/projects/$PROJ/messages/$MSG_PHASE" > /tmp/r_del.json
curl -s -H "Origin: $BASE" -b /tmp/c_owner.txt "$BASE/api/projects/$PROJ/messages?phaseId=$PHASE1" > /tmp/r_chat_after.json
check "soft deleted" "True" "$(jqget "str(d['messages'][0]['deletedAt'] is not None)" < /tmp/r_chat_after.json)"
check "body emptied" "" "$(jqget "d['messages'][0]['body']" < /tmp/r_chat_after.json)"
# پیام جدید برای خروجی MD
curl -s -H "Origin: $BASE" -b /tmp/c_member.txt -H 'Content-Type: application/json' -X POST "$BASE/api/projects/$PROJ/messages" \
  -d "{\"body\":\"پیام ماندگار فاز برای خروجی\",\"phaseId\":\"$PHASE1\"}" > /dev/null

echo "=== خروجی MD فاز ==="
EXP=$(curl -s -H "Origin: $BASE" -b /tmp/c_owner.txt "$BASE/api/projects/$PROJ/phases/$PHASE1/export.md")
case "$EXP" in *"اهداف فاز 1"*) ok "export goals";; *) bad "export goals";; esac
case "$EXP" in *"فوری"*) ok "export tag";; *) bad "export tag";; esac
case "$EXP" in *"github.com/example/repo"*) ok "export link";; *) bad "export link";; esac
case "$EXP" in *"محتوای تست فایل MD"*) ok "export file content";; *) bad "export file content";; esac
case "$EXP" in *"پیام ماندگار فاز برای خروجی"*) ok "export chat";; *) bad "export chat";; esac

echo "=== ارزش‌گذاری نهایی توسط مالک ==="
curl -s -H "Origin: $BASE" -b /tmp/c_owner.txt -H 'Content-Type: application/json' -X PUT "$BASE/api/projects/$PROJ" \
  -d '{"valuationAmount":3000000000,"valuationCurrency":"تومان","valuationNote":"ارزش نهایی طرح"}' > /tmp/r_val.json
check "valuation amount" "3000000000" "$(jqget "str(int(d['project']['valuation']['amount']))" < /tmp/r_val.json)"
check "valuation_at set" "True" "$(jqget "str(d['project']['valuation']['at'] is not None)" < /tmp/r_val.json)"
curl -s -H "Origin: $BASE" -b /tmp/c_member.txt -H 'Content-Type: application/json' -X PUT "$BASE/api/projects/$PROJ" \
  -d '{"valuationAmount":1}' > /tmp/r_val403.json
check "member valuation 403" "forbidden" "$(jqget "d.get('error','')" < /tmp/r_val403.json)"

echo "=== passport.md ==="
PP=$(curl -s -H "Origin: $BASE" -b /tmp/c_owner.txt "$BASE/api/projects/$PROJ/passport.md")
case "$PP" in *"هدف اصلی"*) ok "passport goals";; *) bad "passport goals";; esac
case "$PP" in *"ارزش نهایی طرح"*) ok "passport valuation";; *) bad "passport valuation";; esac

echo "=== بایگانی و بازگردانی ==="
curl -s -H "Origin: $BASE" -b /tmp/c_owner.txt -H 'Content-Type: application/json' -X POST "$BASE/api/projects/$PROJ/archive" -d '{}' > /tmp/r_arch.json
check "archived" "True" "$(jqget "str(d['project']['archivedAt'] is not None)" < /tmp/r_arch.json)"
curl -s -H "Origin: $BASE" -b /tmp/c_owner.txt -H 'Content-Type: application/json' -X POST "$BASE/api/projects/$PROJ/unarchive" -d '{}' > /tmp/r_unarch.json
check "unarchived" "None" "$(jqget "str(d['project']['archivedAt'])" < /tmp/r_unarch.json)"

echo "=== داشبورد: جستجو و فیلتر ==="
curl -s -H "Origin: $BASE" -b /tmp/c_member.txt "$BASE/api/projects?status=active&q=آزمون" > /tmp/r_dash.json
check "dashboard search" "1" "$(jqget "len(d['projects'])" < /tmp/r_dash.json)"
curl -s -H "Origin: $BASE" -b /tmp/c_member.txt "$BASE/api/projects?status=active&q=ناموجود" > /tmp/r_dash2.json
check "dashboard no match" "0" "$(jqget "len(d['projects'])" < /tmp/r_dash2.json)"

echo "=== آخرین مالک حذف نمی‌شود ==="
curl -s -H "Origin: $BASE" -b /tmp/c_owner.txt -X DELETE "$BASE/api/projects/$PROJ/members/$OWNER_ID" > /tmp/r_last.json
check "last owner guard" "last_owner" "$(jqget "d.get('error','')" < /tmp/r_last.json)"

echo ""
echo "RESULT: PASS=$PASS FAIL=$FAIL"
