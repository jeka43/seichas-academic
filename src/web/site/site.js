// Сайт «Сейчас»: один момент на первом экране (стопка дел → одна карточка) и живой таймер в его демонстрации.
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

// Стопка дел сжимается в карточку «Сейчас» — один раз, когда телефон виден
const pick = document.getElementById("pick");
if (pick) {
  if (reduce || !("IntersectionObserver" in window)) pick.classList.add("done");
  else {
    const io = new IntersectionObserver((es) => {
      if (es.some((e) => e.isIntersecting)) { setTimeout(() => pick.classList.add("done"), 650); io.disconnect(); }
    }, { threshold: 0.4 });
    io.observe(pick);
  }
}

// Таймер в демонстрации: тикает, как в приложении (только пока блок на экране)
const timer = document.getElementById("timer"), par = document.getElementById("par"), bar = document.getElementById("ringBar");
if (timer && !reduce) {
  let s = 18 * 60 + 42, p = 6 * 60 + 15, visible = false;
  const fmt = (x) => `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
  const LEN = 326.7, TOTAL = 45 * 60;
  new IntersectionObserver((es) => { visible = es.some((e) => e.isIntersecting); }).observe(timer);
  setInterval(() => {
    if (!visible) return;
    s++; p++;
    timer.textContent = fmt(s);
    par.textContent = fmt(p);
    bar.style.strokeDashoffset = String(LEN * (1 - Math.min(1, s / TOTAL)));
  }, 1000);
  bar.style.strokeDashoffset = String(LEN * (1 - s / TOTAL));
}
