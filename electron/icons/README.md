# App icon

SwimResults logo, taken from the iOS Manager app (`iosManagerApplication/SwimResultsManager/Assets.xcassets/AppIcon
Standard.appiconset/logo_ios_gradient_app.png`, 1024 px, same as the SwimResults iOS app).

| File | Used for | Shape |
|---|---|---|
| `icon.icns` | macOS app bundle and DMG | rounded tile 824 px with shadow in a 1024 px canvas (macOS icon grid), 16–1024 px |
| `icon.ico` | Windows exe, Squirrel installer | rounded tile, full size, 16–256 px |
| `icon.png` | window/taskbar icon (`main.js`, Windows/Linux) | as `.ico`, 512 px |

Regenerate (ImageMagick, macOS `iconutil`), from the ManagerApplication folder:

```bash
SRC="../iosManagerApplication/SwimResultsManager/Assets.xcassets/AppIcon Standard.appiconset/logo_ios_gradient_app.png"
T=$(mktemp -d)
magick -size 824x824 xc:none -fill white -draw "roundrectangle 0,0 823,823 185,185" $T/mask824.png
magick "$SRC" -resize 824x824 $T/mask824.png -compose DstIn -composite $T/tile824.png
magick -size 1024x1024 xc:none \( $T/tile824.png -background "rgba(0,0,0,0.35)" -shadow 60x10+0+10 \) \
  -gravity center -geometry +0+6 -composite $T/tile824.png -gravity center -composite $T/mac1024.png
mkdir $T/icon.iconset
for s in 16 32 128 256 512; do
  magick $T/mac1024.png -resize ${s}x${s} $T/icon.iconset/icon_${s}x${s}.png
  magick $T/mac1024.png -resize $((s*2))x$((s*2)) $T/icon.iconset/icon_${s}x${s}@2x.png
done
iconutil -c icns $T/icon.iconset -o electron/icons/icon.icns
magick -size 1024x1024 xc:none -fill white -draw "roundrectangle 0,0 1023,1023 190,190" $T/mask1024.png
magick "$SRC" $T/mask1024.png -compose DstIn -composite $T/win1024.png
magick $T/win1024.png -define icon:auto-resize=256,128,64,48,32,24,16 electron/icons/icon.ico
magick $T/win1024.png -resize 512x512 electron/icons/icon.png
```
