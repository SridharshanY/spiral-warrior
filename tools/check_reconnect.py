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

# Run the client's actual countdown and retry dialog code with a stalled socket.
start = source.index("t.prototype.refreshCountLabel = function() {")
label = source[start:source.index("t.prototype.onDestroy", start)]
start = source.index("t.expireReconnectPanel = function() {")
prompt = source[start:source.index("t.replaceTagInSkillDesc", start)]
test = """
const assert = require("node:assert/strict");
function t() {this._count=0;this.node={valid:true};this.reconnectCountLabel={};}
const cc={isValid:n=>n.valid},r={x3:{RECONNECT_TIME:6}},s={default:{}};
const o={ui:t},h={default:{instance:{getSceneMgr:()=>({isLoginScene:()=>false})}}};
const I={x3:{LayerType:{TickLoadingPanel:1}}},P={default:{}},Te=()=> "retry";
let resets=0,closes=0,retries=0,dialogs=0,returns=0,remove=0,again,cancel;
const mgr={reset(){resets++},isReconnecting:()=>!resets,reconnect(){retries++}};
const f={default:{instance:{client:{getReconnectMgr:()=>mgr,closeSocket(){closes++},resetSocket(){}}}}};
t.getText=()=>({format:(i,n)=>i+"/"+n});
t.removeLoadingPanel=()=>remove++;
t.returnToLoginScene=()=>returns++;
t.createHintUI_SureCancel=(msg,yes,_,no)=>{dialogs++;again=yes;cancel=no};
""" + label + prompt + """
const panel=new t();
for(let i=0;i<18;i++)panel.refreshCountLabel();
assert.equal(panel.reconnectCountLabel.string,"17/18");
assert.equal(dialogs,0);
const done=new t();
done.node.valid=false;
done._count=18;
done.refreshCountLabel();
assert.equal(closes,0);
for(let i=0;i<900;i++)panel.refreshCountLabel();
assert.deepEqual([closes,dialogs,remove],[1,1,1]);
again(); assert.equal(retries,1);
cancel(); assert.equal(returns,1);
console.log("Reconnect timeout, dismissal and recovery passed");
"""
subprocess.run(["node"],input=test.encode(),check=True)
