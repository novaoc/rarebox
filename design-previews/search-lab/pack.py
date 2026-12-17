"""Build the portable, self-contained Search Lab. Requires the public catalog snapshot."""
from pathlib import Path
import argparse,base64,gzip,re
p=Path(__file__).resolve().parent
a=argparse.ArgumentParser()
a.add_argument('--catalog',type=Path,default=p/'catalog.json')
a.add_argument('--output',type=Path,default=p/'Rarebox Search Lab.html')
args=a.parse_args()
raw=args.catalog.read_bytes()
template=(p/'index.template.html').read_text()
source=re.sub(r'^export +(?=(?:function|const|class) +)', '', (p/'engine.mjs').read_text(),flags=re.M).replace('</script','<\\/script')
template=template.replace('@@ENGINE@@',source).replace('@@DATA@@',base64.b64encode(gzip.compress(raw,compresslevel=8,mtime=0)).decode())
args.output.write_text(template)
print(args.output.name,args.output.stat().st_size)
