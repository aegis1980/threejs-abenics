const overlay = document.getElementById("loading");
const title = document.getElementById("status");
title.insertAdjacentHTML("afterend", `
    <div id="detail"></div>
    <progress aria-labelledby="status" aria-describedby="detail"></progress>
    <div class="metrics">
        <span></span>
        <time aria-label="Elapsed time"></time>
    </div>
    <button type="button" hidden>Try again</button>
`);
const detail = document.getElementById("detail");
const bar = overlay.querySelector("progress");
const metric = overlay.querySelector(".metrics span");
const clock = overlay.querySelector("time");

function stage(heading, description, label) {
    title.textContent = heading;
    detail.textContent = description;
    metric.textContent = label;
    bar.removeAttribute("value");
    // Callers about to do synchronous work can await a paint of the new stage.
    return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

function updateClock() {
    const seconds = Math.floor(performance.now() / 1000);
    const pad = number => String(number).padStart(2, "0");
    clock.textContent = `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`;
}

function download(url) {
    stage("Downloading gears", "Waiting for the model", "Connecting");
    return new Promise((resolve, reject) => {
        const request = new XMLHttpRequest();
        request.open("GET", url);
        request.responseType = "arraybuffer";
        request.onprogress = ({ loaded, total, lengthComputable }) => {
            const received = Math.ceil(loaded / 1000);
            if (lengthComputable && total > 0) {
                bar.value = loaded / total;
                detail.textContent = `${received} of ${Math.ceil(total / 1000)} kB`;
                metric.textContent = `${Math.floor(bar.value * 100)}%`;
            } else {
                detail.textContent = `${received} kB received`;
                metric.textContent = "In progress";
            }
        };
        request.onerror = () => reject(new Error("Check your connection and try again."));
        request.onload = () => {
            if (request.status < 200 || request.status >= 300) {
                reject(new Error(`The model download failed (HTTP ${request.status}).`));
                return;
            }
            resolve(request.response);
        };
        request.send();
    });
}

// Start the indicator before the external Three.js modules have arrived.
export async function start(demo) {
    stage("Starting simulation", "Loading the 3D viewer", "Connecting");
    updateClock();
    const timer = setInterval(updateClock, 1000);
    let viewer;
    try {
        viewer = await demo;
        await viewer.init({ download, stage });
    } catch (error) {
        console.error(error);
        overlay.classList.add("failed");
        title.textContent = "Couldn’t start the demo";
        detail.textContent = viewer
            ? error.message || "Please try again."
            : "The 3D viewer failed to load. Check your connection and try again.";
        const retry = overlay.querySelector("button");
        retry.hidden = false;
        retry.onclick = () => location.reload();
        return;
    } finally {
        clearInterval(timer);
    }

    overlay.style.pointerEvents = "none";
    if (overlay.animate && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
        await overlay.animate({ opacity: [1, 0] }, 200).finished;
    }
    overlay.remove();
}
