/* Installed in the Settings component. Positions use a 720-unit screen width. */
(function (panel, sender) {
  var root = panel.node;
  var host = new cc.Node("Gameplay");
  root.addChild(host, 100);
  var id = panel.idLabel.node;
  host.setPosition(root.convertToNodeSpaceAR(id.convertToWorldSpaceAR(cc.v2(0,0))));
  host.scale = cc.winSize.width / 720;

  function box(parent, x, y, w, h, color, action) {
    var n = new cc.Node("Resource control");
    parent.addChild(n);
    n.setPosition(x,y);
    n.setContentSize(w,h);
    var g = n.addComponent(cc.Graphics);
    n.paint = function (fill) {
      g.clear();
      g.fillColor = cc.color().fromHEX(fill);
      g.roundRect(-w/2,-h/2,w,h,10);
      g.fill();
    };
    n.paint(color);
    if (action) n.on(cc.Node.EventType.TOUCH_END, action);
    return n;
  }
  function label(parent, y, text, size, color) {
    var node = new cc.Node("Caption");
    parent.addChild(node);
    node.y = y;
    node.color = cc.color().fromHEX(color || "#ffffff");
    var l = node.addComponent(cc.Label);
    l.fontSize = size;
    l.lineHeight = size + 4;
    l.string = text;
    return l;
  }
  var sheet, status, switches, pending, mask, sequence = 0;
  var event = "sw-resource-options";
  function receive(bits) {
    if (!sheet || !cc.isValid(sheet)) return;
    mask = bits;
    pending = false;
    switches.forEach(function (item, index) {
      var on = bits & (1 << index);
      item.button.paint(on ? "#ffcf42" : "#304964");
      item.caption.string = on ? "ON" : "OFF";
      item.caption.node.color = cc.color().fromHEX(on ? "#192038" : "#ffffff");
    });
    status.string = bits ? "Unlimited mode  /  Unranked" : "Normal resource costs";
  }
  function send(value) {
    pending = true;
    status.string = value == null ? "Loading..." : "Saving...";
    sender.ResourceOptions(value);
    var current = sheet, request = ++sequence;
    panel.scheduleOnce(function () {
      if (sheet === current && pending && request === sequence) {
        pending = false;
        mask = null;
        status.string = "No reply. Close and reopen Gameplay.";
      }
    }, 8);
  }
  function open() {
    if (sheet) return;
    mask = null;
    sheet = box(host,0,150,700,1010,"#101e35");
    sheet.addComponent(cc.BlockInputEvents);
    label(sheet,434,"GAMEPLAY",42);
    label(sheet,365,"Unlimited resources",30,"#ffcf42");
    switches = [];
    [["Currency","Gold and gems"],["Energy","Adventure keys and stamina"],
     ["Materials","Fragments for owned parts"]].forEach(function (row,index) {
      var y = 238 - index*152;
      var bg = box(sheet,0,y,632,132,"#203551");
      label(bg,21,row[0],32).node.x = -85;
      label(bg,-22,row[1],23,"#bcd6ee").node.x = -85;
      var button = box(bg,211,0,148,80,"#304964",function () {
        if (!pending && mask != null) send(mask ^ (1 << index));
      });
      switches.push({button:button,caption:label(button,0,"...",30)});
    });
    label(sheet,-204,"Your earned balances are kept.",26);
    label(sheet,-248,"Story and level progress stay normal.",26);
    status = label(sheet,-317,"",25,"#74e3de");
    label(box(sheet,0,-417,300,85,"#ffcf42",function () {
      sheet.destroy();
      sheet = null;
    }),0,"Done",31,"#192038");
    send(null);
  }
  cc.director.on(event, receive, panel);
  label(box(host,0,58,268,55,"#155e83",open),0,"Gameplay",29);
})(this, o.default.instance.JavaSvrSender);
