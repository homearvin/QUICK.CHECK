// QuickCheck's guided camera (templates/scan.html, aim.py, settingsstore.CAMERA_GUIDED).
//
// The teacher holds the phone over a paper. QuickCheck watches the live picture, draws the
// sheet's four black corner squares as it catches them, says in one line what to do with the
// phone, and takes the photo by itself the moment all four are caught and the picture is
// sharp and bright enough. No shutter to tap, no camera app to come back from: the next
// paper slides under the phone and that one is taken too.
//
// It never judges a frame itself. Every frame goes to aim.py, which measures it with the very
// same reader.py that reads the photo afterwards, so the guide cannot go green on a picture
// QuickCheck would then refuse. One frame is in flight at a time — the next is sent when the
// last answer is back — so a slow phone guides a little less often instead of falling behind.
//
// After the shutter nothing is this file's business: the photo goes to scan.js (window.QCScan)
// and travels the same road as a photo from the phone's camera app — sent one by one, kept on
// the phone until the computer has it, read, sorted, and looked at afterwards from the list.
// While this camera is open, scan.js shows each paper's word here (QCAim.said) instead of
// leaving for that paper's page, so a pile can be photographed without stopping.
(function () {
  var cfg = window.QC_SCAN || {};
  var $ = function (id) { return document.getElementById(id); };

  // Nothing to do unless Settings asked for this camera AND a page is allowed to use the
  // camera here: that needs a safe address, which the QuickCheck app's own 127.0.0.1 is and a
  // phone opening the laptop over Wi-Fi is not. Then the phone's camera app button stays.
  var usable = !!(cfg.aimUrl && window.QCScan && window.isSecureContext &&
                  navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  var guidedBtn = $('guidedBtn');
  if (!usable || !guidedBtn) return;

  var FRAME_PX = cfg.aimFramePx || 1280;   // aim.FRAME_LONG_SIDE: what a frame is sent at
  var FRAME_QUALITY = 0.6;                 // enough to find the squares and measure sharpness
  var PHOTO_QUALITY = 0.92;                // the photo that is kept and read
  var GAP_MS = 60;                         // a breath between frames, so the phone keeps up
  var READY_FRAMES = 2;                    // two good answers in a row before shooting
  var GONE_FRAMES = 2;                     // the paper must leave the picture before the next
  var SAID_MS = 1600;                      // how long a paper's word stays on screen

  var view = $('camView'), draw = $('camDraw'), say = $('camSay'), count = $('camCount');
  var flash = $('camFlash'), taken = $('camTaken');
  var stream = null, live = false, opening = false, size = '';
  var goodRun = 0, goneRun = 0, armed = false, sleeping = false;
  var shots = 0;                   // papers this camera has taken, shown so a shot is never in doubt
  var pendingRetake = null;        // a paper that must be taken again: the next shot replaces it
  var saidTimer = null, lastSay = '', holdUntil = 0;
  var box = { x: 0, y: 0, w: 0, h: 0 };

  // ---- opening and closing ----------------------------------------------------------
  guidedBtn.hidden = false;
  $('shootBtn').hidden = true;         // one "Take a paper" button, not two
  guidedBtn.addEventListener('click', open);
  $('camClose').addEventListener('click', close);
  $('camShoot').addEventListener('click', function () { if (live && !sleeping) shoot(); });

  function open() {
    // A camera takes a moment to come on, and a phone that seems to do nothing gets tapped
    // again. A second tap must never start a second camera and a second loop.
    if (live || opening) return;
    opening = true;
    window.QCScan.wakeAudio();         // a browser only allows the tick after a tap
    tell('Starting the camera…');
    shots = 0;                         // this run's tally, so the number always means "just now"
    showShots();
    if (count) count.hidden = true;
    $('cam').hidden = false;
    // The biggest picture the camera will give: faint pencil needs the pixels. The phone
    // hands over the best it has and the numbers below say what that turned out to be.
    navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' },
               width: { ideal: 3840 }, height: { ideal: 2160 } }
    }).then(function (got) {
      stream = got;
      view.srcObject = got;
      return Promise.resolve(view.play());     // older WebViews answer nothing at all
    }).then(function () {
      opening = false;
      live = true;
      armed = true;
      size = view.videoWidth + 'x' + view.videoHeight;
      fit();
      loop();
    })['catch'](function (err) {
      // No camera, or the teacher said no: back to the phone's camera app, which always works.
      opening = false;
      $('cam').hidden = true;
      guidedBtn.hidden = true;
      $('shootBtn').hidden = false;
      qcToast(err && err.name === 'NotAllowedError'
        ? 'QuickCheck may not use the camera, so papers are taken with your phone\'s camera app. '
          + 'Allow the camera in your phone\'s settings for QuickCheck to guide you.'
        : 'This phone\'s camera could not be opened, so papers are taken with your camera app.', 'warn');
    });
  }

  function close() {
    live = false;
    if (stream) stream.getTracks().forEach(function (track) { track.stop(); });
    stream = null;
    view.srcObject = null;
    $('cam').hidden = true;
    clearTimeout(saidTimer);
  }

  // A phone that sleeps or an app sent to the background: let the camera go, so it is not
  // held while QuickCheck is not on screen. The teacher taps the button again.
  document.addEventListener('visibilitychange', function () { if (document.hidden && live) close(); });
  window.addEventListener('pagehide', close);

  // ---- one frame at a time ----------------------------------------------------------
  var small = document.createElement('canvas');
  var full = document.createElement('canvas');

  /** The live picture, shrunk to the size aim.py measures, as a canvas. */
  function frameCanvas(canvas, longSide) {
    var vw = view.videoWidth, vh = view.videoHeight;
    var k = longSide ? Math.min(1, longSide / Math.max(vw, vh)) : 1;
    canvas.width = Math.round(vw * k);
    canvas.height = Math.round(vh * k);
    canvas.getContext('2d').drawImage(view, 0, 0, canvas.width, canvas.height);
    return canvas;
  }

  function loop() {
    // Nothing is sent while a photo is being put together: the phone has one job at a time,
    // and a frame posted during the shutter only makes the shutter slower.
    if (!live || !view.videoWidth || sleeping) { next(); return; }
    frameCanvas(small, FRAME_PX).toBlob(function (blob) {
      if (!blob || !live) { next(); return; }
      var form = new FormData();
      form.append('frame', blob, 'frame.jpg');
      fetch(cfg.aimUrl, { method: 'POST', body: form, credentials: 'same-origin',
                          headers: { 'X-CSRF-Token': qcCsrf() } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (guide) {
          if (guide && guide.corners) watch(guide);
          next();
        })['catch'](function () { next(); });      // a lost frame costs nothing: the next is near
    }, 'image/jpeg', FRAME_QUALITY);
  }

  function next() { if (live) setTimeout(loop, GAP_MS); }

  /** What one answer from aim.py means: draw it, say it, and shoot when it is time. */
  function watch(guide) {
    fit();
    paint(guide);
    if (sleeping) return;                  // just shot: the words and the shutter wait
    // A paper that was taken keeps the camera from shooting it twice: it has to leave the
    // picture before the next shot. Until it does, the screen keeps that paper's word
    // instead of telling the teacher to hold a phone over a paper already taken. (A paper
    // to take AGAIN is the same paper, so said() arms the camera straight away.)
    if (!armed) {
      goneRun = guide.found.length <= 1 ? goneRun + 1 : 0;
      if (goneRun < GONE_FRAMES) {
        // Say what the camera is waiting for, once the paper's own word has had its moment.
        // Silence here is what makes a teacher think the shot failed and take it again.
        if (Date.now() > holdUntil) tell('Taken — slide the next paper in');
        return;
      }
      armed = true;
      goneRun = 0;
    }
    tell(guide.hint);
    goodRun = guide.ready ? goodRun + 1 : 0;
    if (goodRun >= READY_FRAMES) shoot();
  }

  // ---- taking the photo -------------------------------------------------------------
  // The order here is the whole point. Putting a 4K photo together takes a phone a moment —
  // measured at 384ms for a 2400x3400 frame on a laptop, longer on a phone — and the tick,
  // the buzz and the words all used to wait for it to finish. The shutter fired in silence,
  // so a teacher took the same paper two or three times, sure nothing had happened (Arvin,
  // 2 Dec 2026). Now everything she can see or feel happens AT the shutter, and the photo is
  // made afterwards, once the screen has caught up.
  function shoot() {
    goodRun = 0;
    armed = false;
    sleeping = true;
    var replace = pendingRetake;
    pendingRetake = null;

    blink();                                  // the picture flashes white
    window.QCScan.tick(false);                // the tick and the buzz
    if (!replace) { shots += 1; showShots(); }
    tell(replace ? 'Taken again · reading it…' : 'Taken ✓ · reading it…', 'good');

    // Let the phone paint that before it starts the heavy work, or the flash lands late and
    // the teacher is back to guessing.
    painted(function () {
      frameCanvas(full, 0).toBlob(function (blob) {
        sleeping = false;
        if (!blob) {
          armed = true;
          if (!replace) { shots -= 1; showShots(); }
          tell('That photo could not be made — hold the phone over the paper again', 'bad');
          return;
        }
        window.QCScan.add(named(blob), replace);
      }, 'image/jpeg', PHOTO_QUALITY);
    });
  }

  /** Run fn after the browser has drawn what we just changed. */
  function painted(fn) {
    if (window.requestAnimationFrame) requestAnimationFrame(function () { setTimeout(fn, 0); });
    else setTimeout(fn, 32);
  }

  function blink() {
    if (!flash) return;
    flash.classList.remove('is-on');
    void flash.offsetWidth;                   // restart the animation on the very next shot
    flash.classList.add('is-on');
  }

  function showShots() {
    if (!taken) return;
    taken.hidden = shots < 1;
    taken.textContent = shots === 1 ? '1 paper taken' : shots + ' papers taken';
  }

  /** The photo with a name on it: how it was taken and how big the camera gave it, so the
      accuracy log can hold guided photos up against photos from the camera app. */
  function named(blob) {
    try {
      return new File([blob], 'guided-' + size + '.jpg', { type: 'image/jpeg' });
    } catch (e) {
      return blob;                      // an old WebView: the photo still travels, unnamed
    }
  }

  // ---- the word on each paper, shown here while this camera is open ------------------
  window.QCAim = {
    isOpen: function () { return live; },
    said: function (row) {
      if (!row) return;
      var bad = row.status === 'retake';
      // Take it again: the same paper is still under the phone, so the next shot replaces
      // this one instead of adding a second paper for the same learner.
      pendingRetake = bad ? row.id : null;
      goodRun = 0;                        // fresh good frames before anything is shot again
      if (bad) armed = true;
      count.hidden = false;
      count.className = 'fx-pill' + (bad ? ' is-bad' : row.status === 'ready' ? '' : ' is-warn');
      count.textContent = 'Paper ' + row.n + (bad ? ' ✗' : ' ✓');
      tell(bad ? row.reason : 'Paper ' + row.n + ' read · next paper', bad ? 'bad' : 'good');
    }
  };

  function tell(words, kind) {
    if (words === lastSay && !kind) return;
    lastSay = words;
    say.textContent = words;
    say.className = 'fx-cam-say' + (kind ? ' is-' + kind : '');
    clearTimeout(saidTimer);
    if (kind) {
      // A paper's own word gets its moment before the camera starts nudging again.
      holdUntil = Date.now() + SAID_MS;
      saidTimer = setTimeout(function () { lastSay = ''; say.className = 'fx-cam-say'; }, SAID_MS);
    }
  }

  // ---- drawing the guide over the picture --------------------------------------------
  // The picture is shown whole (CSS object-fit: contain), never cropped, so a corner square
  // the frame caught is a corner square the teacher can see. box is where that whole picture
  // sits inside the screen; aim.py's positions are fractions of it.
  function fit() {
    var rect = view.getBoundingClientRect();
    var dpr = window.devicePixelRatio || 1;
    if (draw.width !== Math.round(rect.width * dpr) || draw.height !== Math.round(rect.height * dpr)) {
      draw.width = Math.round(rect.width * dpr);
      draw.height = Math.round(rect.height * dpr);
    }
    var vw = view.videoWidth || rect.width, vh = view.videoHeight || rect.height;
    var k = Math.min(rect.width / vw, rect.height / vh);
    box = { x: (rect.width - vw * k) / 2 * dpr, y: (rect.height - vh * k) / 2 * dpr,
            w: vw * k * dpr, h: vh * k * dpr, dpr: dpr };
  }

  var TEAL = '#1d8c80', AMBER = '#c8810c', CORAL = '#d4573f', WHITE = 'rgba(255,255,255,.92)';

  function at(point) { return [box.x + point[0] * box.w, box.y + point[1] * box.h]; }

  function paint(guide) {
    var pen = draw.getContext('2d');
    var dpr = box.dpr || 1;
    pen.clearRect(0, 0, draw.width, draw.height);
    var corners = guide.corners;
    var placed = corners.filter(function (c) { return c.at; });

    // The sheet's own outline, once there is enough to know where it is. Drawn through the
    // corners in the order they go round the sheet (aim.CORNERS: top-left, top-right,
    // bottom-right, bottom-left), so it is the paper's shape, tilt and all.
    if (placed.length === corners.length) {
      pen.beginPath();
      corners.forEach(function (c, i) {
        var p = at(c.at);
        if (i) pen.lineTo(p[0], p[1]); else pen.moveTo(p[0], p[1]);
      });
      pen.closePath();
      pen.strokeStyle = guide.ready ? TEAL : WHITE;
      pen.lineWidth = (guide.ready ? 4 : 2) * dpr;
      pen.stroke();
    } else {
      // Nothing to lock onto yet: a plain A4-shaped frame to aim at, so the phone has a
      // place to be rather than a dark screen.
      var w = box.w * 0.82, h = Math.min(box.h * 0.9, w * 1.414);
      pen.strokeStyle = 'rgba(255,255,255,.5)';
      pen.lineWidth = 2 * dpr;
      pen.setLineDash([12 * dpr, 10 * dpr]);
      pen.strokeRect(box.x + (box.w - w) / 2, box.y + (box.h - h) / 2, w, h);
      pen.setLineDash([]);
    }

    // Each corner square: solid teal once it is caught, a hollow ring where one is known to
    // be but cannot be seen (a shadow, a finger, or just outside the picture).
    corners.forEach(function (c) {
      if (!c.at) return;
      var p = at(c.at), r = 13 * dpr;
      pen.beginPath();
      pen.arc(p[0], p[1], r, 0, 2 * Math.PI);
      if (c.seen) {
        pen.fillStyle = TEAL;
        pen.fill();
        pen.strokeStyle = '#fff';
        pen.lineWidth = 3 * dpr;
      } else {
        pen.strokeStyle = guide.found.length >= 2 ? CORAL : AMBER;
        pen.lineWidth = 3.5 * dpr;
      }
      pen.stroke();
    });
  }

  window.addEventListener('resize', fit);
  window.addEventListener('orientationchange', fit);
})();
