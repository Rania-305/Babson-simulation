#!/usr/bin/env sh
# Downloads ground heights for campus from the USGS 3D Elevation Program into data/campus-elevation.json.
# Run from the repo root:  sh scripts/fetch-elevation.sh   (needs curl and perl)
# The grid lines up with the map projection in js/config.js. Data: U.S. Geological Survey, public domain.
set -e
OUT=data/campus-elevation.json TMP=$(mktemp)
trap 'rm -f "$TMP"' EXIT
# campus bounds (js/map/campus.js) plus a small margin: south-west corner in map meters, spacing, columns, rows
X0=-1096 Y0=-816 STEP=4 COLS=496 ROWS=380
# 1 m pixels, so that every grid point averages the 4 x 4 pixels around it
URL=$(perl -e 'my ($x,$y,$s,$c,$r)=@ARGV; my $kx=111320*cos(42.2955*atan2(1,1)/45); my $ky=110540;
  printf "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?bbox=%.9f,%.9f,%.9f,%.9f&bboxSR=4326&imageSR=4326&size=%d,%d&format=tiff&pixelType=F32&compression=None&interpolation=RSP_BilinearInterpolation&adjustAspectRatio=false&f=image",
  -71.2665+($x-$s/2)/$kx, 42.2955+($y-$s/2)/$ky, -71.2665+($x+($c-0.5)*$s)/$kx, 42.2955+($y+($r-0.5)*$s)/$ky, $c*$s, $r*$s' -- "$X0" "$Y0" "$STEP" "$COLS" "$ROWS")
# the server is often busy for a moment
curl -sSf -m 60 --retry 6 --retry-delay 4 -A "campus-sim-map-fetch/0.1" "$URL" -o "$TMP" || { echo "USGS server unavailable; kept the existing $OUT" >&2; exit 1; }
perl -MMIME::Base64 -e '
  my ($file,$x0,$y0,$s,$c,$r)=@ARGV; my ($W,$H)=($c*$s,$r*$s);
  open F,"<",$file or die; binmode F; local $/; my $d=<F>;
  my $e=substr($d,0,2) eq "II" ? "<" : ">"; die "not a TIFF\n" unless unpack("S$e",substr($d,2,2))==42;
  my ($ifd,%t)=(unpack("L$e",substr($d,4,4)));
  for my $i (0..unpack("S$e",substr($d,$ifd,2))-1) {
    my ($tag,$ty,$n,$v)=unpack("S$e S$e L$e a4",substr($d,$ifd+2+12*$i,12));
    my $f=$ty==3?"S$e":$ty==4?"L$e":next; my $z=($ty==3?2:4)*$n;
    $t{$tag}=[unpack("($f)*",$z<=4?substr($v,0,$z):substr($d,unpack("L$e",$v),$z))];
  }
  die "unexpected size or format\n" unless $t{256}[0]==$W && $t{257}[0]==$H && $t{258}[0]==32 && ($t{259}[0]//1)==1;
  my @px; # rows run north to south
  if ($t{322}) { my ($tw,$th)=($t{322}[0],$t{323}[0]); my $across=int(($W+$tw-1)/$tw);
    for my $k (0..$#{$t{324}}) { my @v=unpack("(f$e)*",substr($d,$t{324}[$k],$tw*$th*4)); my ($tx,$ty)=(($k%$across)*$tw,int($k/$across)*$th);
      for my $j (0..$th-1) { last if $ty+$j>=$H; for my $i (0..$tw-1) { last if $tx+$i>=$W; $px[($ty+$j)*$W+$tx+$i]=$v[$j*$tw+$i] } } } }
  else { push @px, unpack("(f$e)*",substr($d,$t{273}[$_],$t{279}[$_])) for 0..$#{$t{273}} }
  my @h; my $min=1e9;
  for my $j (0..$r-1) { for my $i (0..$c-1) { my $sum=0;
    for my $b (0..$s-1) { for my $a (0..$s-1) { my $v=$px[($H-1-$j*$s-$b)*$W+$i*$s+$a]; die "gap in the data\n" if !defined $v || $v<-100 || $v>1000; $sum+=$v } }
    my $m=$sum/$s/$s; push @h,$m; $min=$m if $m<$min } }
  my $datum=int($min);
  printf "{\n  \"source\": \"USGS 3D Elevation Program (3DEP), public domain\",\n  \"about\": \"heights: base64 of little-endian uint16, centimeters above datum (meters above sea level), row by row from the south-west corner (x0, y0) going east, then north\",\n  \"x0\": %d, \"y0\": %d, \"step\": %d, \"cols\": %d, \"rows\": %d, \"datum\": %d,\n  \"heights\": \"%s\"\n}\n",
    $x0,$y0,$s,$c,$r,$datum,encode_base64(pack("(S<)*",map { int(($_-$datum)*100+0.5) } @h),"");
' -- "$TMP" "$X0" "$Y0" "$STEP" "$COLS" "$ROWS" > "$TMP.json"
mv "$TMP.json" "$OUT"
echo "Updated $OUT"
