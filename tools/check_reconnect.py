"""Exercise the patched client methods against a simulated native socket."""
from pathlib import Path
import subprocess
from patch_reconnect import patch_reconnect

source = patch_reconnect(Path("scratch/js_96/project.js").read_text(encoding="utf8"))
subprocess.run(["node", "--check"], input=source.encode(), check=True)


def method(name):
    start = source.index("e.prototype." + name + " = function", source.index("WebSocketClient: [ function"))
    return source[start:source.index("\n};\ne.prototype.", start) + 3]


start = source.index("e.prototype.reconnect = function() {\nif (!1 === u.default.instance.getSceneMgr()")
reconnect = source[start:source.index("e.prototype.update =", start)]
script = """
const assert = require('node:assert/strict');
const b = {Idle:0, ConnectingLogicServer:1, Logined:2};
const l = {x3:{isAndroidPlatform:()=>false}};
const T = {ReportConnectMgr:{inst:{ReportData(){}}},ReportType:{}};
const h=T, c={x3:{}}, s={default:{instance:{}}};
let login=false, retries=0;
const u={default:{instance:{getSceneMgr:()=>({isLoginScene:()=>login})}}};
l.ui={addLoadingPanel(){}};
c.x3.LayerType={};
class WebSocket {close(){this.onclose({})}}
function e(){}
""" + reconnect + "".join(method(n) for n in ["connect","onClose","resetSocket","closeSocket"]) + """
const client=new e();
Object.assign(client,{_connectTimeOutScheduler:{start(){},stop(){}},onTimeOut(){},
    reconnectWS(){retries++}});
client._reconnectMgr=Object.assign(new e(),{_client:client,_reconnectTimes:0,
    isCanReconnect:()=>false,reconnectReportTD(){}});
client.connect('local');
client.state=b.Logined;
const old=client.socket;
old.close();
assert.equal(retries,1);
client.connect('local');
client.state=b.Logined;
old.close();
assert.equal(client.state,b.Logined);
client.closeSocket();
assert.equal(retries,1);
login=true;
client._reconnectMgr.reconnect();
assert.equal(retries,1);
"""
subprocess.run(["node"], input=script.encode(), check=True)
