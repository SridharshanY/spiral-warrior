"""Apply the local reconnect fix to the supplied 1.1.0.96 client before packaging."""


def patch_reconnect(source):
    def replace_once(old, new):
        nonlocal source
        if source.count(old) != 1:
            raise ValueError("Unexpected client source around " + old[:45])
        source = source.replace(old, new, 1)

    guard = "e.prototype.reconnect = function() {\nif (!1 !== u.default.instance.getSceneMgr().isLoginScene()) {"
    replace_once(guard, guard.replace("!1 !==", "!1 ==="))

    # A delayed close from an old socket must not tear down its replacement.
    replace_once("this.socket.onclose = function(e) {\nt.onClose(e, t.socket);",
                 """var connectedSocket = this.socket;
this.socket.onclose = function(e) {
if (connectedSocket !== t.socket) return;
t.onClose(e, connectedSocket);""")
    replace_once('l.x3.log("onClose", e);\n};\ne.prototype.onSocketClose',
                 """if (this.state === b.Logined) {
this.resetSocket();
console.log("[Reconnect] Lost game connection");
this._reconnectMgr.reconnect();
}
};
e.prototype.onSocketClose""")
    # Clear the reference first, including for synchronous native close callbacks.
    replace_once("this.socket.close();\nthis.socket = void 0;\nthis._connectTimeOutScheduler.stop();",
                 """var closingSocket = this.socket;
this.socket = void 0;
closingSocket.close();
this._connectTimeOutScheduler.stop();""")
    return source
