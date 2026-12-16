const product = document.querySelector('#product');
const kind = document.querySelector('#kind');
const ticket = document.querySelector('#ticket');
const email = document.querySelector('.email');
function compose() {
  const number = ticket.value.replace(/[^0-9]/g, '');
  if (ticket.value !== number) ticket.value = number;
  const subject = '[' + product.value + '] ' + kind.value + (number ? ' (#' + number + ')' : '');
  const prompt = [
    'Please describe the problem and your app or browser version.',
    'Please describe the problem. Include the diagnostic receipt if available or attach a redacted log excerpt only.',
    'Please send instructions for a private transfer. Approximate recording size and problem:'
  ][kind.selectedIndex];
  email.href = 'mailto:BimmerVision@ProtonMail.com?subject=' + encodeURIComponent(subject)
    + '&body=' + encodeURIComponent(prompt + '\r\n\r\n');
}
for (const input of [product,kind,ticket]) input.addEventListener('input',compose);
window.addEventListener('pageshow',compose);
compose();
