import os, sys, time, json, threading, subprocess, faulthandler, asyncio
from pathlib import Path
from urllib.request import urlopen, Request
R=Path(__file__).resolve().parent.parent; P=R/"build"/"programa"; D=R/"build"/"dados"; D.mkdir(parents=True,exist_ok=True)
sys.path.insert(0,str(R/"services/stt-server/src")); os.environ["PYTHONPATH"]=str(R/"services/stt-server/src")
os.environ["OMT_STORAGE_PATH"]=str(D/"omt"); (D/"omt").mkdir(exist_ok=True)
from autolibras_stt import omt
import numpy as np
def say(*a): print(round(time.time()-T,1),*a,flush=True)
T=time.time()
if "rx" in sys.argv:
    faulthandler.dump_traceback_later(20,exit=True)
    say("rx carregando"); l=omt.load(P/"omt"); say("rx criando")
    r=l.omt_receive_create(sys.argv[2].encode(),2,2,0); say("rx criado",bool(r))
    n=0
    while time.time()-T<12:
        p=l.omt_receive(r,2,1000); n+=bool(p)
    say("rx quadros",n); os._exit(0)
o=omt.OmtOutput(P/"omt"); o.start(); time.sleep(2); say("A saida",o.status(),"enviados",o.sent)
def gen():
    im=np.zeros((960,720,4),np.uint8); im[400:]=[255,0,0,255]; b=im.tobytes()
    while True:
        t=time.time(); o.push(b); time.sleep(max(0,1/30-(time.time()-t)))
threading.Thread(target=gen,daemon=True).start(); time.sleep(3); a=o.sent; time.sleep(3); say("ritmo",(o.sent-a)/3,o.status())
for addr in ("omt://127.0.0.1:6400",):
    say("B recebe",addr); subprocess.run([sys.executable,__file__,addr,"rx"],timeout=60)
for f in (D/"omt").rglob("*.log*"): print("---",f.name); print(f.read_text(errors="replace")[-2500:])
o.close(); say("fechou")
from autolibras_stt import tf, navegador
os.environ["TF_LIBRAS_NAVEGADOR"]="0"
import uvicorn
app,net=tf.build(P,D,8787)
s=uvicorn.Server(uvicorn.Config(app,host="127.0.0.1",port=8787,log_config=None,ws_per_message_deflate=False))
threading.Thread(target=s.run,daemon=True).start(); time.sleep(3)
net.output=omt.OmtOutput(P/"omt")  # sem iniciar o envio: so conta quadros
b=navegador.find_browser(); say("C navegador",b)
CH=r"C:\Program Files\Google\Chrome\Application\chrome.exe"
for name,extra in (("chrome",["--use-angle=swiftshader","--enable-unsafe-swiftshader"]),("swiftshader",["--use-angle=swiftshader","--enable-unsafe-swiftshader"]),):
    exe=CH if name=="chrome" else b; h=navegador.HiddenBrowser("http://127.0.0.1:8787/janela.html?rede=1&status=1",D/("nav-"+name)); cmd=h._command(exe)[:-1]+extra+["--enable-logging=stderr","--v=0","--remote-debugging-port=0",h.url]
    with (D/f"{name}.txt").open("wb") as f: pr=subprocess.Popen(cmd,stdout=f,stderr=f)
    for _ in range(9):
        time.sleep(5); say(name,"fps",net.output.fps,"novo",net.output.fresh)
    print(subprocess.run(["powershell","-c","Get-Process | Sort CPU -Desc | Select -First 8 Name,Id,CPU,WS | Format-Table | Out-String; (Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory; (Get-CimInstance Win32_Processor).NumberOfLogicalProcessors"],capture_output=True,text=True).stdout,flush=True)
    subprocess.run(["taskkill","/F","/T","/PID",str(pr.pid)],capture_output=True); time.sleep(2)
    t=(D/f"{name}.txt").read_text(errors="replace"); print("\n".join(l[:300] for l in t.splitlines() if "CONSOLE" in l or "ERROR" in l)[-3000:],flush=True)
