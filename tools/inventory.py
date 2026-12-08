import re, sys, json
src = open(sys.argv[1]).read()
s0 = src.index("<script>") + len("<script>"); s1 = src.rindex("</script>")
js = src[s0:s1].split("\n")
# top-level block starts: a line at column 0 that isn't a closing brace/continuation
starts = []
for i, l in enumerate(js):
    if not l or l[0] in " \t})]": continue
    if l.startswith(("//", "/*")) and starts and i - 1 >= 0 and js[i-1].startswith(("//","/*")):
        continue
    starts.append(i)
blocks = []
for k, a in enumerate(starts):
    b = starts[k+1] if k + 1 < len(starts) else len(js)
    text = "\n".join(js[a:b])
    m = re.match(r'(?:\s*//[^\n]*\n|\s*/\*.*?\*/\s*\n)*\s*(?:async\s+)?(?:function\s+(\w+)|const\s+(\w+)|let\s+(\w+)|var\s+(\w+)|class\s+(\w+))', text, re.S)
    name = next((g for g in m.groups() if g), None) if m else None
    dom = bool(re.search(r'\$\(|\bdocument\b|\bwindow\b|\btoast\(|\bbusy\(|\brender[A-Z]\w*\(|\bdrawLane\(|\blocalStorage\b|\bidb(Get|Put|Del)?\(|\bac\(\)|\bactx\b|\bP\.(?:live|idx|sched)|\bplayhead\b|\bselSec\b|\bselEnt\b|\bview\b|\bzoom\b|\bpps\b|\bmultiSec\b|\bmultiEnt\b|\bhist\b|\bsaveLocal\(|\binvalidate\(|\btl\(\)', text))
    blocks.append({"i": a, "n": b - a, "name": name, "dom": dom, "head": js[a][:90]})
json.dump(blocks, open(sys.argv[2], "w"))
core = [b for b in blocks if not b["dom"]]; ui = [b for b in blocks if b["dom"]]
print(len(blocks), "blocks;", len(core), "pure (", sum(b["n"] for b in core), "lines );", len(ui), "screen (", sum(b["n"] for b in ui), "lines )")
print("PURE:", " ".join(str(b["name"]) for b in core))
