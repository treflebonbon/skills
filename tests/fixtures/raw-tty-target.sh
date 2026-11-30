# raw-tty-command.ts が with-env 越しに起動する target。$1=継承 FD、$2・$3=渡された argv。
# Bun は起動時に SIGINT の ignore を書き換えるため、継承の観測は Bash で行う。
stat=$(</proc/$$/stat)
f=(${stat##*) })
hex() { printf %s "$1" | od -An -tx1 | tr -d ' \n'; }
mask=false ignore=false tty=false foreground=false
while read -r key value; do
  case $key in
    SigBlk:) (("0x$value" & 0x200)) && mask=true ;;
    SigIgn:) (("0x$value" & 0x2)) && ignore=true ;;
  esac
done </proc/$$/status
[ -t 0 ] && [ -t 1 ] && [ -t 2 ] && tty=true
[ "${f[2]}" = "${f[5]}" ] && foreground=true
printf '{"pid":%s,"descriptor":%s,"tty":%s,"foreground":%s,"mask":%s,"ignore":%s,"argv":["%s","%s"],"prepared":"%s"}\n' \
  $$ "$(stat -Lc %i /proc/self/fd/$1)" $tty $foreground $mask $ignore "$(hex "$2")" "$(hex "$3")" "$HOOK_VAR"
read -r line
[ "$line" = "terminal input" ] || exit 1
echo "input received"
trap 'kill $! 2>/dev/null; exit 37' USR2
while :; do
  sleep 100 &
  wait $!
done
