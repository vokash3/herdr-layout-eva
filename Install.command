#!/bin/sh
set -eu
src=$(CDPATH= cd -- "$(dirname "$0")" && pwd -P)
dest=${HERDR_APP_HOME:-"$HOME/.config/herdr-app"}
mods='agents changes chrome files launch pane spaces status switch tabs toast'

if command -v herdr-app >/dev/null 2>&1; then
    app=$(command -v herdr-app)
elif [ -x "$HOME/.local/bin/herdr-app" ]; then
    app="$HOME/.local/bin/herdr-app"
elif [ -x "/Applications/Herdr.app/Contents/MacOS/Herdr" ]; then
    app=/Applications/Herdr.app/Contents/MacOS/Herdr
elif [ -x "$HOME/Applications/Herdr.app/Contents/MacOS/Herdr" ]; then
    app="$HOME/Applications/Herdr.app/Contents/MacOS/Herdr"
else
    echo 'Не находим Herdr. Сначала устанавливаем Herdr и открываем его один раз. В README.md есть ручной способ.' >&2
    exit 1
fi

check_free() {
    if [ -e "$dest/$1" ] || [ -L "$dest/$1" ]; then
        printf 'Видим существующий путь %s. Сохраняем его без изменений и останавливаем установку.\n' "$dest/$1" >&2
        exit 1
    fi
}

for file in layouts/eva-custom.json layouts/eva-custom.png themes/eva-custom.json; do
    check_free "$file"
done
for mod in $mods; do
    check_free "mods/eva-custom-$mod"
done

echo 'Проверяем целостность файлов Eva Custom.'
if command -v shasum >/dev/null 2>&1; then
    (cd "$src" && shasum -a 256 -c SHA256SUMS >/dev/null)
elif command -v sha256sum >/dev/null 2>&1; then
    (cd "$src" && sha256sum -c SHA256SUMS >/dev/null)
else
    echo 'Не находим shasum или sha256sum. Для ручной установки открываем README.md.' >&2
    exit 1
fi

echo 'Проверяем 11 модулей в Herdr.'
# Herdr writes editor support files into each checked module. Keep the
# original package usable even on a read-only mount.
scratch=$(mktemp -d "${TMPDIR:-/tmp}/eva-custom.XXXXXXXX")
trap 'rm -r -- "$scratch"' EXIT
for mod in $mods; do
    cp -R "$src/mods/eva-custom-$mod" "$scratch/"
    "$app" check "$scratch/eva-custom-$mod"
done

printf 'Устанавливаем Eva Custom в %s.\n' "$dest"
mkdir -p "$dest/mods" "$dest/themes" "$dest/layouts"
for mod in $mods; do
    folder="mods/eva-custom-$mod"
    mkdir "$dest/$folder"
    cp -R "$src/$folder/." "$dest/$folder/"
done
for file in themes/eva-custom.json layouts/eva-custom.png layouts/eva-custom.json; do
    (set -C; cat "$src/$file" > "$dest/$file")
done
echo 'Готово. В Herdr открываем Settings → Look → Layout и выбираем Eva Custom.'
