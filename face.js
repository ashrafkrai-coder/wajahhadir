import * as faceapi from './vendor/face-api.esm.js';
import { faceScanStatus } from './app-core.js';

const MODEL_URL = './vendor/models';
const MIN_SAMPLES = 3;
const MAX_SAMPLES = 8;
const DISTANCE_LIMIT = 0.6;
const MATCH_MARGIN = 0.03;
const STABLE_MATCH_FRAMES = 2;
const DETECTION_INTERVAL = 250; // Penambahbaikan 1: Throttle pengesanan untuk menjimatkan bateri/CPU

export function initFaceAttendance({ students, selectedStudent, isPresent, confirmPresent, saveFace, deleteFace, notify }) {
  const $ = (id) => document.getElementById(id);
  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
  const dialog = $('faceDialog');
  const video = $('faceVideo');
  const canvas = $('faceCanvas');
  const status = $('faceStatus');
  const ctx = canvas.getContext('2d'); // Penambahbaikan 2: Cache konteks kanvas

  let stream = null;
  let modelsReady = false;
  let mode = '';
  let targetStudent = null;
  let samples = [];
  let loopRunning = false;
  let detectionBusy = false;
  let lastDetectionTime = 0;
  let lastDetectionResult = null;
  let hits = new Map();
  let identified = new Map();
  let dismissed = new Set();
  let facingMode = 'user';

  function renderIdentified() {
    const list = $('faceRecognizedList');
    const confirm = $('faceConfirmBtn');
    const entries = [...identified.values()];
    list.hidden = mode !== 'scan' || entries.length === 0;
    list.innerHTML = entries.map(({ student }) => `<div class="face-recognized-row"><span><strong>${escapeHtml(student.nama)}</strong><small>${escapeHtml(student.kelas || 'Kelas belum ditetapkan')}</small></span><button type="button" class="text-button danger-text" data-face-remove="${escapeHtml(student.id)}">Buang</button></div>`).join('');
    confirm.disabled = entries.length === 0;
    confirm.textContent = `Sahkan hadir (${entries.length})`;
  }

  function setStatus(message, error = false) {
    status.textContent = message;
    status.classList.toggle('error', error);
  }

  function drawFaceLabel(text, x, y) {
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,0.8)';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = '#fff';
    ctx.fillText(text, x, y);
  }

  function drawFaceOutline(box, color) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2, canvas.width / 400);
    ctx.setLineDash([ctx.lineWidth * 3, ctx.lineWidth * 2]);
    ctx.beginPath();
    ctx.ellipse(
      box.x + box.width / 2,
      box.y + box.height / 2,
      box.width * 0.55,
      box.height * 0.58,
      0,
      0,
      Math.PI * 2
    );
    ctx.stroke();
    ctx.restore();
  }

  async function ensureModels() {
    if (modelsReady) return;
    setStatus('Memuatkan model pengecaman wajah…');
    try {
      const backendReady = await faceapi.tf.setBackend('webgl');
      if (!backendReady) await faceapi.tf.setBackend('cpu');
    } catch {
      await faceapi.tf.setBackend('cpu');
    }
    await faceapi.tf.ready();
    
    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
      faceapi.nets.faceLandmark68TinyNet.loadFromUri(MODEL_URL),
      faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL)
    ]);
    modelsReady = true;
  }

  async function openCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Pelayar ini tidak menyokong akses kamera atau memerlukan sambungan HTTPS.');
    }
    closeCamera();
    
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: facingMode }, width: { ideal: 960 }, height: { ideal: 720 } }
    });
    
    // Penambahbaikan 4: Pasang listener SEBELUM menetapkan srcObject untuk mengelakkan race condition
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Kamera mengambil masa terlalu lama untuk bersedia.')), 15000);
      const ready = () => {
        if (video.readyState >= 2 && video.videoWidth > 0) {
          clearTimeout(timeout);
          video.removeEventListener('loadedmetadata', ready);
          video.removeEventListener('loadeddata', ready);
          resolve();
        }
      };
      video.addEventListener('loadedmetadata', ready);
      video.addEventListener('loadeddata', ready);
      video.srcObject = stream;
    });
    
    await video.play();
  }

  function closeCamera() {
    loopRunning = false;
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
      stream = null;
    }
    video.srcObject = null;
    if (canvas.width > 0 && canvas.height > 0) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }

  async function switchCamera() {
    facingMode = facingMode === 'user' ? 'environment' : 'user';
    if (loopRunning) {
      closeCamera();
      await openCamera();
      loopRunning = true;
      frame();
    }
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
    
    // Pastikan jarak adalah cukup dekat DAN ada jurang yang jelas dengan padanan kedua terbaik
    return best && best.distance <= DISTANCE_LIMIT && (second - best.distance) >= MATCH_MARGIN ? best : null;
  }

  async function frame() {
    if (!loopRunning) return;

    const now = performance.now();
    // Penambahbaikan 5: Throttle pengesanan wajah (cth: setiap 250ms) supaya UI tidak beku
    if (video.readyState >= 2 && !detectionBusy && (now - lastDetectionTime > DETECTION_INTERVAL)) {
      detectionBusy = true;
      lastDetectionTime = now;

      try {
        if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
        }

        const results = await faceapi.detectAllFaces(video, new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 }))
          .withFaceLandmarks(true)
          .withFaceDescriptors();
        
        lastDetectionResult = results; // Simpan untuk butang 'Ambil sampel'
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        if (mode === 'enrol') {
          const detection = results.length === 1 ? results[0].detection : null;
          const isReady = detection && detection.score >= 0.6 && detection.box.width >= video.videoWidth * 0.15;
          
          const captureBtn = $('faceCaptureBtn');
          captureBtn.disabled = !isReady || samples.length >= MAX_SAMPLES;
          if (detection) {
            drawFaceOutline(detection.box, isReady ? '#34c759' : '#f0ad4e');
          } else if (results.length > 1) {
            results.forEach(({ detection: face }) => drawFaceOutline(face.box, '#f0ad4e'));
          }
          
          if (results.length === 1) {
            setStatus(isReady
              ? `Wajah sedia. Ambil ${MIN_SAMPLES}–${MAX_SAMPLES} sampel dengan pose berbeza (${samples.length}/${MAX_SAMPLES}).`
              : 'Dekatkan wajah dan pastikan ia berada dalam bingkai.');
          } else if (results.length > 1) {
            setStatus('Pastikan seorang sahaja di hadapan kamera.', true);
          } else {
            setStatus('Letakkan wajah di hadapan kamera.', true);
          }
        } else {
          const seen = new Set();
          const matchedThisFrame = new Set();
          const pendingMatches = new Map();
          const recognized = [];
          const alreadyPresentNames = [];
          const dismissedNames = [];
          
          for (const result of results) {
            const match = getMatches(result.descriptor);
            const box = result.detection.box;
            
            ctx.lineWidth = Math.max(2, canvas.width / 400);
            ctx.strokeStyle = match ? '#38c878' : '#f0ad4e';
            ctx.strokeRect(box.x, box.y, box.width, box.height);
            
            if (!match) {
              ctx.fillStyle = '#f0ad4e';
              ctx.font = `600 ${Math.max(14, canvas.width / 40)}px system-ui`;
              ctx.fillText('Tidak dikenali', box.x, Math.max(18, box.y - 8));
              continue;
            }
            
            const id = match.student.id;
            const alreadyPresent = isPresent(id);
            const alreadyStaged = identified.has(id);
            const wasDismissed = dismissed.has(id);
            if (alreadyStaged || wasDismissed || alreadyPresent) {
              if (alreadyStaged) recognized.push(match.student.nama);
              else if (alreadyPresent) alreadyPresentNames.push(match.student.nama);
              else dismissedNames.push(match.student.nama);
              ctx.font = `600 ${Math.max(14, canvas.width / 40)}px system-ui`;
              const note = alreadyPresent ? 'telah hadir' : wasDismissed ? 'diabaikan' : 'untuk semakan';
              drawFaceLabel(`${match.student.nama} · ${note}`, box.x, Math.max(18, box.y - 8));
              continue;
            }
            seen.add(id);
            let hitCount = hits.get(id) || 0;
            if (!matchedThisFrame.has(id)) {
              matchedThisFrame.add(id);
              hitCount += 1;
              hits.set(id, hitCount);
            }
            
            let label = `${match.student.nama} (${hitCount}/${STABLE_MATCH_FRAMES})`;
            if (hitCount >= STABLE_MATCH_FRAMES) {
              identified.set(id, { student: match.student });
              renderIdentified();
              recognized.push(match.student.nama);
              label = `${match.student.nama} · semak`;
              hits.delete(id); // Reset selepas berjaya
            } else {
              pendingMatches.set(id, `${match.student.nama} (${hitCount}/${STABLE_MATCH_FRAMES})`);
            }
            
            ctx.font = `600 ${Math.max(14, canvas.width / 40)}px system-ui`;
            drawFaceLabel(label, box.x, Math.max(18, box.y - 8));
          }
          
          // Kurangkan 'hits' untuk wajah yang hilang dari bingkai
          for (const id of hits.keys()) {
            if (!seen.has(id)) {
              hits.set(id, Math.max(0, hits.get(id) - 1));
            }
          }
          
          setStatus(faceScanStatus({
            review: recognized,
            pending: [...pendingMatches.values()],
            alreadyPresent: alreadyPresentNames,
            ignored: dismissedNames,
            detectedCount: results.length
          }));
        }
      } catch (error) {
        console.error('[Wajah] Pengesanan gagal:', error);
        setStatus('Pengesanan terganggu. Cuba laraskan cahaya.', true);
      } finally {
        detectionBusy = false;
      }
    }
    
    // Gunakan requestAnimationFrame untuk kemas kini UI yang lancar, walaupun pengesanan di-throttle
    requestAnimationFrame(frame);
  }

  async function startCamera() {
    if (loopRunning || stream || !dialog.open) return;
    try {
      await ensureModels();
      setStatus('Meminta kebenaran kamera...');
      await openCamera();
      loopRunning = true;
      frame();
    } catch (error) {
      closeCamera();
      const msg = error.name === 'NotAllowedError'
        ? 'Akses kamera ditolak. Sila benarkan kamera dalam tetapan pelayar.'
        : error.message;
      setStatus(msg, true);
      notify(msg, 'error');
    }
  }

  async function open(modeName, student = null) {
    mode = modeName;
    targetStudent = student;
    samples = [];
    hits.clear();
    identified.clear();
    dismissed.clear();
    lastDetectionResult = null;
    
    $('faceDialogTitle').textContent = mode === 'enrol' ? `Daftar wajah: ${student.nama}` : 'Imbas kehadiran';
    $('faceEnrollControls').hidden = mode !== 'enrol';
    $('faceScanNotice').hidden = mode !== 'scan';
    $('faceScanControls').hidden = mode !== 'scan';
    dialog.classList.toggle('is-scan', mode === 'scan');
    $('faceRecognizedList').hidden = mode !== 'scan';
    $('faceFinishScanBtn').disabled = false;
    renderIdentified();
    
    const captureBtn = $('faceCaptureBtn');
    const saveBtn = $('faceSaveBtn');
    captureBtn.disabled = true;
    saveBtn.disabled = true;
    captureBtn.textContent = 'Ambil sampel (0)';
    
    if (!dialog.open) dialog.showModal();
    const consentCheck = $('faceConsentCheck');
    if (consentCheck && !consentCheck.checked) {
      setStatus('Sahkan kebenaran sekolah dan penjaga untuk mengaktifkan kamera.');
      return;
    }
    await startCamera();
  }

  // Penambahbaikan 7: Gunakan lastDetectionResult, JANGAN panggil detectAllFaces lagi
  $('faceCaptureBtn').addEventListener('click', () => {
    if (samples.length >= MAX_SAMPLES || detectionBusy || !lastDetectionResult) return;
    
    const results = lastDetectionResult;
    if (results.length !== 1 || results[0].detection.score < 0.6 || results[0].detection.box.width < video.videoWidth * 0.15) {
      setStatus('Pastikan hanya satu wajah yang jelas dan cukup dekat.', true);
      return;
    }
    
    const newSample = Array.from(results[0].descriptor);
    
    // Semak jika sampel terlalu serupa dengan yang sudah diambil (elak duplikasi)
    const isTooSimilar = samples.some((saved) => faceapi.euclideanDistance(newSample, saved) < 0.08);
    if (isTooSimilar) {
      setStatus('Sampel terlalu serupa. Tukar sedikit pose atau arah pandangan.', true);
      return;
    }
    
    // Bundarkan untuk jimat ruang penyimpanan di Google Sheets
    const roundedSample = newSample.map((value) => Math.round(value * 10000) / 10000);
    samples.push(roundedSample);
    
    const captureBtn = $('faceCaptureBtn');
    const saveBtn = $('faceSaveBtn');
    captureBtn.textContent = `Ambil sampel (${samples.length})`;
    captureBtn.disabled = samples.length >= MAX_SAMPLES;
    saveBtn.disabled = samples.length < MIN_SAMPLES;
    
    setStatus(`${samples.length} sampel diambil. ${samples.length < MIN_SAMPLES ? `Perlu sekurang-kurangnya ${MIN_SAMPLES}.` : 'Boleh simpan wajah.'}`);
  });

  $('faceSaveBtn').addEventListener('click', async () => {
    if (!targetStudent || samples.length < MIN_SAMPLES) return;
    
    const saveBtn = $('faceSaveBtn');
    saveBtn.disabled = true;
    setStatus('Menyimpan ciri wajah ke Google Sheets…');
    
    try {
      await saveFace(targetStudent.id, samples);
      // Kemaskini state tempatan supaya UI serta-merta反映 perubahan
      const student = students().find(s => s.id === targetStudent.id);
      if (student) student.wajah = samples;
      
      notify(`Wajah ${targetStudent.nama} berjaya didaftarkan.`);
      dialog.close();
    } catch (error) {
      setStatus(`Gagal menyimpan: ${error.message}`, true);
      notify(`Gagal menyimpan: ${error.message}`, 'error');
      saveBtn.disabled = false;
    }
  });

  $('faceDialogClose').addEventListener('click', () => dialog.close());
  
  $('faceFinishScanBtn').addEventListener('click', () => {
    closeCamera();
    $('faceFinishScanBtn').disabled = true;
    setStatus(identified.size
      ? 'Semak nama murid yang dikesan. Buang padanan yang salah, kemudian sahkan kehadiran.'
      : 'Tiada nama disahkan. Rekod kehadiran tidak diubah.');
  });

  $('faceCamSwitch').addEventListener('click', () => {
    setStatus(facingMode === 'user' ? 'Tukar ke kamera belakang…' : 'Tukar ke kamera depan…');
    switchCamera().catch((error) => {
      setStatus('Gagal menukar kamera: ' + error.message, true);
      facingMode = facingMode === 'user' ? 'environment' : 'user';
    });
  });

  $('faceConfirmBtn').addEventListener('click', () => {
    const confirmed = [...identified.values()].map(({ student }) => student);
    if (!confirmed.length) return;
    confirmPresent(confirmed);
    dialog.close();
  });

  $('faceRecognizedList').addEventListener('click', (event) => {
    const button = event.target.closest('[data-face-remove]');
    if (!button) return;
    identified.delete(button.dataset.faceRemove);
    dismissed.add(button.dataset.faceRemove);
    renderIdentified();
  });
  
  dialog.addEventListener('close', () => { 
    closeCamera(); 
    targetStudent = null; 
    samples = []; 
    hits.clear();
    identified.clear();
    dismissed.clear();
    facingMode = 'user';
    dialog.classList.remove('is-scan');
  });

  $('faceConsentCheck').addEventListener('change', () => {
    if (!$('faceConsentCheck').checked && dialog.open) {
      closeCamera();
      setStatus('Persetujuan dibatalkan. Kamera dihentikan.');
      return;
    }
    if ($('faceConsentCheck').checked && dialog.open && !loopRunning) startCamera();
  });

  $('faceScanBtn').addEventListener('click', () => {
    const hasEnrolledStudents = students().some((student) => student.wajah?.length >= MIN_SAMPLES);
    if (!hasEnrolledStudents) {
      notify('Sila daftar wajah sekurang-kurangnya seorang murid dahulu.', 'error');
      return;
    }
    open('scan');
  });

  $('faceNavScanBtn').addEventListener('click', () => $('faceScanBtn').click());

  // Event delegation untuk senarai murid
  $('studentList').addEventListener('click', async (event) => {
    const button = event.target.closest('[data-face-action]');
    if (!button) return;
    
    const student = selectedStudent(button.dataset.id);
    if (!student) return;
    
    if (button.dataset.faceAction === 'enrol') {
      open('enrol', student);
    } else if (button.dataset.faceAction === 'delete') {
      if (confirm(`Padam templat wajah bagi ${student.nama}? Tindakan ini tidak boleh diundur.`)) {
        try {
          await deleteFace(student.id);
          student.wajah = [];
          notify(`Data wajah ${student.nama} berjaya dipadam.`);
        } catch (error) { 
          notify(`Gagal memadam: ${error.message}`, 'error'); 
        }
      }
    }
  });
}
