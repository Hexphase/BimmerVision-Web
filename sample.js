// A standalone sample using the dry-weather demo poster and MP4. No access to user recordings.
const preview = document.querySelector('dialog');
const still = document.querySelector('#still');
const clip = preview.querySelector('video');
const caption = document.querySelector('#caption');
const angles = [...document.querySelectorAll('[data-angle]')];
let active = 0;
function showAngle(index) {
  active = (index + angles.length) % angles.length;
  caption.textContent = angles[active].querySelector('.corner').textContent + ' camera';
  still.querySelector('.crop').className = 'crop view' + active;
  clip.hidden = true;
  still.hidden = false;
  if (!preview.open) preview.showModal();
}
angles.forEach((button, i) => button.onclick = () => showAngle(i));
document.querySelector('#prev').onclick = () => showAngle(active - 1);
document.querySelector('#next').onclick = () => showAngle(active + 1);
preview.addEventListener('keydown', event => {
  if (still.hidden) return;
  if (event.key === 'ArrowLeft') showAngle(active - 1);
  if (event.key === 'ArrowRight') showAngle(active + 1);
});
document.querySelector('#watch').onclick = event => {
  if (!preview.showModal) return;
  event.preventDefault();
  caption.textContent = 'Sample drive';
  clip.hidden = false;
  still.hidden = true;
  preview.showModal();
  clip.play().catch(() => { /* Native controls remain available. */ });
};
preview.addEventListener('close', () => clip.pause());
preview.addEventListener('click', event => {
  if (event.target === preview) preview.close();
});
