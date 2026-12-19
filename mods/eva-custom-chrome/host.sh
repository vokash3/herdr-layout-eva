#!/bin/sh
# One poll, as the desktop user. The optional root is for procfs/sysfs fixtures.
export LC_ALL=C
fields=" ${1-cpu memory network thermal power disk swap load} "
proc=${2:-}/proc
sys=${2:-}/sys

enabled() { case "$fields" in *" $1 "*) return 0 ;; *) return 1 ;; esac; }

# Only emit a record for an attribute that exists and was readable this time.
attribute() {
  if [ -r "$2" ] && IFS= read -r value < "$2"; then
    printf '%s %s\n' "$1" "$value"
  fi
}

if enabled cpu && [ -r "$proc/stat" ]; then
  IFS= read -r cpu < "$proc/stat" && printf '%s\n' "$cpu"
fi
if { enabled memory || enabled swap; } && [ -r "$proc/meminfo" ]; then
  while read -r key amount rest; do
    case "$key" in
      MemTotal:|MemAvailable:|MemFree:|Buffers:|Cached:|SReclaimable:|Shmem:)
        enabled memory && printf '%s %s\n' "$key" "$amount" ;;
      SwapTotal:|SwapFree:) enabled swap && printf '%s %s\n' "$key" "$amount" ;;
    esac
  done < "$proc/meminfo"
fi
if enabled network && [ -r "$proc/net/dev" ]; then
  if [ -r "$proc/net/route" ]; then
    while read -r nic dest gw flags ref use metric mask rest; do
      if [ "$dest" = 00000000 ] && [ "$mask" = 00000000 ]; then
        printf 'route4 %s %s %s\n' "$nic" "$metric" "$flags"
      fi
    done < "$proc/net/route"
  fi
  if [ -r "$proc/net/ipv6_route" ]; then
    while read -r dest prefix src plen gw metric ref use flags nic; do
      if [ "$prefix" = 00 ]; then
        printf 'route6 %s %s %s\n' "$nic" "$metric" "$flags"
      fi
    done < "$proc/net/ipv6_route"
  fi
  while IFS=' :' read -r nic rx packets errs drop fifo frame comp multi tx rest; do
    case "$rx" in ''|*[!0-9]*) continue ;; esac
    printf 'net %s %s %s\n' "$nic" "$rx" "$tx"
  done < "$proc/net/dev"
fi
if enabled thermal; then
  for zone in "$sys"/class/thermal/thermal_zone*; do
    [ -r "$zone/type" ] && read -r sensor < "$zone/type" || continue
    case "$sensor" in
      x86_pkg_temp|cpu*|CPU*|soc*|SoC*) attribute temp "$zone/temp" ;;
    esac
  done
  for hw in "$sys"/class/hwmon/hwmon*; do
    [ -r "$hw/name" ] && read -r driver < "$hw/name" || continue
    case "$driver" in coretemp|k10temp|zenpower|cpu_thermal|cpu_thermal_zone|fam15h_power) ;; *) continue ;; esac
    for input in "$hw"/temp*_input; do
      [ -r "$input" ] && read -r temp < "$input" || continue
      base=${input%_input}
      label=; crit=
      [ ! -r "${base}_label" ] || read -r label < "${base}_label"
      [ ! -r "${base}_crit" ] || read -r crit < "${base}_crit"
      printf 'sensor %s %s %s\n' "$temp" "${crit:--}" "$label"
    done
  done
  for cpu in "$sys"/devices/system/cpu/cpu[0-9]*; do
    for counter in "$cpu"/thermal_throttle/*_throttle_count; do
      attribute "throttle ${cpu##*/}.${counter##*/}" "$counter"
    done
  done
fi
if enabled power; then
  if [ -d "$sys/class/power_supply" ]; then printf 'power\n'; fi
  for supply in "$sys"/class/power_supply/*; do
    [ -r "$supply/type" ] || continue
    printf 'supply\n'
    for key in type scope present online status capacity energy_now energy_full power_now power_avg voltage_now charge_now charge_full current_now current_avg time_to_empty_now time_to_empty_avg; do
      attribute "attr $key" "$supply/$key"
    done
  done
fi
if enabled load && [ -r "$proc/loadavg" ]; then
  read -r one five fifteen rest < "$proc/loadavg" && printf 'load %s %s %s\n' "$one" "$five" "$fifteen"
fi
if enabled disk; then
  # The HOME mount can be separate from /. Do not include any path in the output.
  df -Pk "$HOME" 2>/dev/null | awk 'NR == 2 {for (i=5;i<=NF;i++) if ($i ~ /^[0-9]+%$/) {print "disk", $i+0; exit}}'
fi
exit 0
