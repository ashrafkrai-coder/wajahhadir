import * as faceapi from './vendor/face-api.esm.js';

const MODEL_URL = './vendor/models';
const MIN_SAMPLES = 3;
const MAX_SAMPLES = 8;
const DISTANCE_LIMIT = 0.5;
const MATCH_MARGIN = 0.03;

export function initFaceAttendance({ students, selectedStudent, setPresent, setUnmarkedAbsent, saveFace, deleteFace, notify }) {
  const $ = (id) => document.getElementById(id);
  const dialog = $('faceDialog');
  const video = $('faceVideo');
  const canvas = $('faceCanvas');
  const status = $('faceStatus');
  let active = null;
  let stream = null;
  let modelsReady = false;
  let mode = '';
  let targetStudent = null;
  let samples = [];
  let loopRunning = false;
  let busy = false;
  let captureBusy = false;
  let hits = new Map();

  function setStatus(message, error = false) {
    status.textContent = message;
    status.classList.toggle('error', error);
  }

  async function ensureModels() {
    if (modelsReady) return;
    setStatus('Memuatkan model pengecaman wajah…');
    let backendReady = false;
    try { backendReady = await faceapi.tf.setBackend('webgl'); } catch {}
    if (!backendReady) await faceapi.tf.setBackend('cpu');
    await faceapi.tf.ready();
    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
      faceapi.nets.faceLandmark68TinyNet.loadFromUri(MODEL_URL),
      faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL)
    ]);
    modelsReady = true;
  }

  async function openCamera() {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Kamera memerlukan HTTPS atau localhost dan pelayar yang menyokong kamera.');
    closeCamera();
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'user' }, width: { ideal: 960 }, height: { ideal: 720 } }
    });
    video.srcObject = stream;
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Kamera mengambil masa terlalu lama untuk bersedia.')), 15000);
      const ready = () => {
        if (video.readyState >= 2 && video.videoWidth) { clearTimeout(timeout); resolve(); }
      };
      video.onloadedmetadata = ready;
      video.onloadeddata = ready;
    });
    await video.play();
  }

  function closeCamera() {
    loopRunning = false;
    if (stream) stream.getTracks().forEach((track) => track.stop());
    stream = null;
    video.srcObject = null;
    canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
  }

  function getMatches(descriptor) {
    const matches = [];
    students().filter((student) => student.wajah?.length >= MIN_SAMPLES).forEach((student) => {
      const distance = Math.min(...student.wajah.map((sample) => faceapi.euclideanDistance(descriptor, sample)));
      matches.push({ student, distance });
    });
    matches.sort((a, b) => a.distance - b.distance);
    const best = matches[0];
    const second = matches[1]?.distance ?? 1;
    return best && best.distance <= DISTANCE_LIMIT && second - best.distance >= MATCH_MARGIN ? best : null;
  }

  async function frame() {
    if (!loopRunning || busy) return;
    if (video.readyState >= 2) {
      busy = true;
      try {
        if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
        }
        const results = await faceapi.detectAllFaces(video, new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 }))
          .withFaceLandmarks(true).withFaceDescriptors();
        canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
        if (mode === 'enrol') {
          const detection = results.length === 1 ? results[0].detection : null;
          const ready = detection && detection.score >= 0.6 && detection.box.width >= video.videoWidth * 0.15;
          $('faceCaptureBtn').disabled = !ready || captureBusy || samples.length >= MAX_SAMPLES;
          setStatus(results.length === 1 ? `Wajah dikesan. Ambil ${MIN_SAMPLES}–${MAX_SAMPLES} sampel dengan pose sedikit berbeza (${samples.length}/${MAX_SAMPLES}).` : results.length > 1 ? 'Pastikan seorang sahaja di hadapan kamera.' : 'Letakkan wajah di hadapan kamera.');
        } else {
          const seen = new Set();
          const recognized = [];
          const ctx = canvas.getContext('2d');
          for (const result of results) {
            const match = getMatches(result.descriptor);
            const box = result.detection.box;
            ctx.lineWidth = Math.max(2, canvas.width / 400);
            ctx.strokeStyle = match ? '#38c878' : '#f0ad4e';
            ctx.strokeRect(box.x, box.y, box.width, box.height);
            if (!match) {
              ctx.fillStyle = '#f0ad4e';
              ctx.font = `${Math.max(14, canvas.width / 40)}px system-ui`;
              ctx.fillText('Tidak dikenali', box.x, Math.max(18, box.y - 8));
              continue;
            }
            const id = match.student.id;
            seen.add(id);
            hits.set(id, (hits.get(id) || 0) + 1);
            let label = `${match.student.nama} (${hits.get(id)}/3)`;
            if (hits.get(id) >= 3) {
              setPresent(id, match.student.nama);
              recognized.push(match.student.nama);
              label = `${match.student.nama} · Hadir`;
              hits.delete(id);
            }
            ctx.fillStyle = '#38c878';
            ctx.font = `600 ${Math.max(14, canvas.width / 40)}px system-ui`;
            ctx.fillText(label, box.x, Math.max(18, box.y - 8));
          }
          for (const id of hits.keys()) if (!seen.has(id)) hits.set(id, Math.max(0, hits.get(id) - 1));
          setStatus(recognized.length ? `Hadir: ${[...new Set(recognized)].join(', ')}` : results.length ? `${results.length} wajah dikesan. Pengesahan memerlukan padanan stabil.` : 'Mencari wajah…');
        }
      } catch (error) {
        console.error('[Wajah] Pengesanan gagal:', error);
        setStatus('Pengesanan terganggu. Cuba laraskan cahaya dan kedudukan.', true);
      } finally { busy = false; }
    }
    if (loopRunning) requestAnimationFrame(frame);
  }

  async function open(modeName, student = null) {
    mode = modeName;
    targetStudent = student;
    samples = [];
    captureBusy = false;
    hits.clear();
    $('faceDialogTitle').textContent = mode === 'enrol' ? `Daftar wajah: ${student.nama}` : 'Imbas kehadiran';
    $('faceEnrollControls').hidden = mode !== 'enrol';
    $('faceScanNotice').hidden = mode !== 'scan';
    $('faceScanControls').hidden = mode !== 'scan';
    $('faceCaptureBtn').disabled = true;
    $('faceSaveBtn').disabled = true;
    $('faceCaptureBtn').textContent = 'Ambil sampel (0)';
    if (!dialog.open) dialog.showModal();
    try {
      await ensureModels();
      setStatus('Meminta kebenaran kamera…');
      await openCamera();
      loopRunning = true;
      frame();
    } catch (error) {
      closeCamera();
      setStatus(error.name === 'NotAllowedError' ? 'Akses kamera ditolak. Benarkan kamera dalam tetapan pelayar.' : error.message, true);
    }
  }

  $('faceCaptureBtn').addEventListener('click', () => {
    if (samples.length >= MAX_SAMPLES || captureBusy) return;
    captureBusy = true;
    $('faceCaptureBtn').disabled = true;
    // Require current stable detection and a single visible face.
    faceapi.detectAllFaces(video, new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 }))
      .withFaceLandmarks(true).withFaceDescriptors().then((results) => {
        if (results.length !== 1 || results[0].detection.score < 0.6 || results[0].detection.box.width < video.videoWidth * 0.15) {
          setStatus('Pastikan hanya satu wajah yang jelas dan cukup dekat.', true);
          captureBusy = false;
          return;
        }
        const sample = Array.from(results[0].descriptor);
        if (samples.some((saved) => faceapi.euclideanDistance(sample, saved) < 0.08)) {
          setStatus('Sampel terlalu serupa. Tukar sedikit pose atau arah pandangan.', true);
          captureBusy = false;
          return;
        }
        samples.push(sample.map((value) => Math.round(value * 10000) / 10000));
        $('faceCaptureBtn').textContent = `Ambil sampel (${samples.length})`;
        $('faceCaptureBtn').disabled = samples.length >= MAX_SAMPLES;
        $('faceSaveBtn').disabled = samples.length < MIN_SAMPLES;
        setStatus(`${samples.length} sampel diambil. ${samples.length < MIN_SAMPLES ? `Perlu sekurang-kurangnya ${MIN_SAMPLES}.` : 'Boleh simpan wajah.'}`);
        captureBusy = false;
      }).catch(() => {
        captureBusy = false;
        setStatus('Gagal menangkap sampel. Cuba lagi.', true);
      });
  });

  $('faceSaveBtn').addEventListener('click', async () => {
    if (!targetStudent || samples.length < MIN_SAMPLES) return;
    $('faceSaveBtn').disabled = true;
    setStatus('Menyimpan ciri wajah ke Google Sheets…');
    try {
      await saveFace(targetStudent.id, samples);
      targetStudent.wajah = samples;
      notify(`Wajah ${targetStudent.nama} berjaya didaftarkan.`);
      dialog.close();
    } catch (error) {
      setStatus(`Gagal menyimpan: ${error.message}`, true);
      $('faceSaveBtn').disabled = false;
    }
  });

  $('faceDialogClose').addEventListener('click', () => dialog.close());
  $('faceFinishScanBtn').addEventListener('click', () => {
    if (!confirm('Tandakan semua murid yang belum dikesan sebagai Tidak hadir untuk sesi ini?')) return;
    setUnmarkedAbsent();
    dialog.close();
  });
  dialog.addEventListener('close', () => { closeCamera(); targetStudent = null; samples = []; });

  $('faceScanBtn').addEventListener('click', () => {
    if (!students().some((student) => student.wajah?.length >= MIN_SAMPLES)) {
      notify('Daftar wajah sekurang-kurangnya seorang murid dahulu.', 'error');
      return;
    }
    open('scan');
  });

  $('studentList').addEventListener('click', async (event) => {
    const button = event.target.closest('[data-face-action]');
    if (!button) return;
    const student = selectedStudent(button.dataset.id);
    if (!student) return;
    if (button.dataset.faceAction === 'enrol') open('enrol', student);
    if (button.dataset.faceAction === 'delete' && confirm(`Padam templat wajah ${student.nama}?`)) {
      try {
        await deleteFace(student.id);
        student.wajah = [];
        notify(`Data wajah ${student.nama} dipadam.`);
      } catch (error) { notify(`Gagal memadam: ${error.message}`, 'error'); }
    }
  });
}
