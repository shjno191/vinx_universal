<script setup lang="ts">
import { ref, onMounted, onUnmounted, computed, nextTick } from 'vue';
import { Icons } from '@vinx/sdk';

interface SlotConfig {
  title: string;
  color: string;
}

const images = ref<(string | null)>([null, null, null, null]);
const selectedIndices = ref<number[]>([]);
const overlayMode = ref(false);
const opacity = ref(0.5);
const showGrid = ref(false);
const isVertical = ref(true); // Default is vertical now
const overlayOffset = ref({ x: 0, y: 0 });
const zoomLevel = ref(1);
const activeSlot = ref<number>(0); // Tracks which slot will receive the next paste
const lockedBaseIndex = ref<number | null>(null); // Explicit locked Base slot

interface WorkspaceData {
  id: number;
  images: (string | null)[];
  selectedIndices: number[];
  overlayMode: boolean;
  opacity: number;
  showGrid: boolean;
  isVertical: boolean;
  overlayOffset: { x: number, y: number };
  zoomLevel: number;
  activeSlot: number;
  lockedBaseIndex: number | null;
}

const workspaces = ref<WorkspaceData[]>([]);
const currentWsId = ref(1);
let nextWsId = 2;

workspaces.value.push({
  id: 1,
  images: [null, null, null, null],
  selectedIndices: [],
  overlayMode: false,
  opacity: 0.5,
  showGrid: false,
  isVertical: true,
  overlayOffset: { x: 0, y: 0 },
  zoomLevel: 1,
  activeSlot: 0,
  lockedBaseIndex: null
});

const saveCurrentWorkspace = () => {
  const ws = workspaces.value.find(w => w.id === currentWsId.value);
  if (ws) {
    ws.images = [...images.value];
    ws.selectedIndices = [...selectedIndices.value];
    ws.overlayMode = overlayMode.value;
    ws.opacity = opacity.value;
    ws.showGrid = showGrid.value;
    ws.isVertical = isVertical.value;
    ws.overlayOffset = { ...overlayOffset.value };
    ws.zoomLevel = zoomLevel.value;
    ws.activeSlot = activeSlot.value;
    ws.lockedBaseIndex = lockedBaseIndex.value;
  }
};

const loadWorkspace = (id: number) => {
  saveCurrentWorkspace();
  const ws = workspaces.value.find(w => w.id === id);
  if (ws) {
    images.value = [...ws.images];
    selectedIndices.value = [...ws.selectedIndices];
    overlayMode.value = ws.overlayMode;
    opacity.value = ws.opacity;
    showGrid.value = ws.showGrid;
    isVertical.value = ws.isVertical;
    overlayOffset.value = { ...ws.overlayOffset };
    zoomLevel.value = ws.zoomLevel;
    activeSlot.value = ws.activeSlot;
    lockedBaseIndex.value = ws.lockedBaseIndex;
    currentWsId.value = id;
  }
};

const createWorkspace = () => {
  saveCurrentWorkspace();
  const id = nextWsId++;
  workspaces.value.push({
    id,
    images: [null, null, null, null],
    selectedIndices: [],
    overlayMode: false,
    opacity: 0.5,
    showGrid: false,
    isVertical: true,
    overlayOffset: { x: 0, y: 0 },
    zoomLevel: 1,
    activeSlot: 0,
    lockedBaseIndex: null
  });
  loadWorkspace(id);
};

const deleteWorkspace = (id: number) => {
  if (workspaces.value.length <= 1) return;
  const ws = workspaces.value.find(w => w.id === id);
  if (ws) {
    ws.images.forEach(url => { if (url) URL.revokeObjectURL(url); });
    workspaces.value = workspaces.value.filter(w => w.id !== id);
    if (currentWsId.value === id) {
      loadWorkspace(workspaces.value[0].id);
    }
  }
};

const showSettings = ref(false);
const slotConfigs = ref<SlotConfig[]>([
  { title: 'Base', color: '#ef4444' },     // Red
  { title: 'IE', color: '#7dd3fc' },       // Light Blue
  { title: 'Chrome', color: '#78350f' },   // Brown
  { title: 'Edge', color: '#2563eb' }      // Blue
]);

const pane1Ref = ref<HTMLElement | null>(null);
const pane2Ref = ref<HTMLElement | null>(null);

const handlePaste = (e: ClipboardEvent) => {
  const items = e.clipboardData?.items;
  if (!items) return;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.type.startsWith('image/')) {
      const blob = item.getAsFile();
      if (blob) {
        const url = URL.createObjectURL(blob);
        
        let targetIdx = activeSlot.value;
        // If the targeted active slot is full, and there is an empty slot somewhere, pick the empty one first.
        // Otherwise, it will overwrite the active slot.
        if (images.value[targetIdx] !== null) {
          const emptyIdx = images.value.findIndex(img => img === null);
          if (emptyIdx !== -1) {
            targetIdx = emptyIdx;
          }
        }

        if (images.value[targetIdx] !== null) {
          URL.revokeObjectURL(images.value[targetIdx]!);
        }

        images.value[targetIdx] = url;
        
        // Auto-select logic based on lockedBaseIndex
        if (lockedBaseIndex.value !== null) {
          if (targetIdx !== lockedBaseIndex.value && selectedIndices.value.length < 2) {
            selectedIndices.value[1] = targetIdx;
          }
        } else {
          if (!selectedIndices.value.includes(targetIdx) && selectedIndices.value.length < 2) {
            selectedIndices.value.push(targetIdx);
          }
        }

        // Move active slot to next
        activeSlot.value = (targetIdx + 1) % 4;
      }
    }
  }
};

// --- Synchronized Scrolling ---
const isSyncing1 = ref(false);
const isSyncing2 = ref(false);

const onScroll1 = () => {
  if (overlayMode.value) return;
  if (!isSyncing1.value) {
    isSyncing2.value = true;
    if (pane2Ref.value && pane1Ref.value) {
      pane2Ref.value.scrollTop = pane1Ref.value.scrollTop;
      pane2Ref.value.scrollLeft = pane1Ref.value.scrollLeft;
    }
  }
  isSyncing1.value = false;
};

const onScroll2 = () => {
  if (overlayMode.value) return;
  if (!isSyncing2.value) {
    isSyncing1.value = true;
    if (pane1Ref.value && pane2Ref.value) {
      pane1Ref.value.scrollTop = pane2Ref.value.scrollTop;
      pane1Ref.value.scrollLeft = pane2Ref.value.scrollLeft;
    }
  }
  isSyncing2.value = false;
};
// -----------------------------

// --- Mouse Panning & Overlay Logic ---
const isDragging = ref(false);
const startPos = ref({ x: 0, y: 0 });
const scrollPos = ref({ left: 0, top: 0 });
const activePane = ref<HTMLElement | null>(null);

const isDraggingOverlay = ref(false);
const overlayStartMouse = ref({ x: 0, y: 0 });
const overlayStartOffset = ref({ x: 0, y: 0 });

const handleMouseDown = (e: MouseEvent, pane: HTMLElement | null) => {
  if (!pane) return;
  
  if (overlayMode.value && (e.target as HTMLElement).classList.contains('top-img')) {
    isDraggingOverlay.value = true;
    overlayStartMouse.value = { x: e.clientX, y: e.clientY };
    overlayStartOffset.value = { ...overlayOffset.value };
    return;
  }
  
  activePane.value = pane;
  isDragging.value = true;
  startPos.value = { x: e.clientX, y: e.clientY };
  scrollPos.value = { left: pane.scrollLeft, top: pane.scrollTop };
  pane.style.cursor = 'grabbing';
};

const onGlobalMouseMove = (e: MouseEvent) => {
  if (isDraggingOverlay.value) {
    const dx = (e.clientX - overlayStartMouse.value.x) / zoomLevel.value;
    const dy = (e.clientY - overlayStartMouse.value.y) / zoomLevel.value;
    overlayOffset.value = {
      x: overlayStartOffset.value.x + dx,
      y: overlayStartOffset.value.y + dy
    };
    return;
  }

  if (isDragging.value && activePane.value) {
    e.preventDefault();
    const dx = e.clientX - startPos.value.x;
    const dy = e.clientY - startPos.value.y;
    activePane.value.scrollLeft = scrollPos.value.left - dx;
    activePane.value.scrollTop = scrollPos.value.top - dy;
  }
};

const onGlobalMouseUp = () => {
  isDraggingOverlay.value = false;
  if (isDragging.value && activePane.value) {
    activePane.value.style.cursor = 'grab';
  }
  isDragging.value = false;
};

const handleKeyDown = (e: KeyboardEvent) => {
  if (!overlayMode.value) return;

  let handled = false;
  const step = (e.shiftKey ? 10 : 1);

  if (e.key === 'ArrowUp') { overlayOffset.value.y -= step; handled = true; }
  if (e.key === 'ArrowDown') { overlayOffset.value.y += step; handled = true; }
  if (e.key === 'ArrowLeft') { overlayOffset.value.x -= step; handled = true; }
  if (e.key === 'ArrowRight') { overlayOffset.value.x += step; handled = true; }

  if (handled) e.preventDefault();
};

const handleWheel = (e: WheelEvent) => {
  if (e.deltaY < 0) {
    zoomIn();
  } else if (e.deltaY > 0) {
    zoomOut();
  }
};
// ---------------------------

onMounted(() => {
  window.addEventListener('paste', handlePaste);
  window.addEventListener('mousemove', onGlobalMouseMove);
  window.addEventListener('mouseup', onGlobalMouseUp);
  window.addEventListener('keydown', handleKeyDown);
});

onUnmounted(() => {
  window.removeEventListener('paste', handlePaste);
  window.removeEventListener('mousemove', onGlobalMouseMove);
  window.removeEventListener('mouseup', onGlobalMouseUp);
  window.removeEventListener('keydown', handleKeyDown);
  saveCurrentWorkspace();
  workspaces.value.forEach(ws => {
    ws.images.forEach(url => { if(url) URL.revokeObjectURL(url) });
  });
});

// --- Slot Selection & Base Locking ---
const setBase = (idx: number) => {
  if (lockedBaseIndex.value === idx) {
    lockedBaseIndex.value = null; // Unbase
  } else {
    lockedBaseIndex.value = idx;
    const currentCompare = selectedIndices.value[1] !== undefined ? selectedIndices.value[1] : undefined;
    selectedIndices.value = [idx];
    if (currentCompare !== undefined && currentCompare !== idx) {
       selectedIndices.value.push(currentCompare);
    }
  }
};

const handleSlotClick = (index: number) => {
  activeSlot.value = index;
  if (images.value[index]) {
    if (lockedBaseIndex.value !== null) {
      if (index === lockedBaseIndex.value) return; // Base is locked, do nothing on click
      
      if (selectedIndices.value[1] === index) {
        selectedIndices.value.splice(1, 1); // Deselect compare
      } else {
        selectedIndices.value[1] = index; // Select compare
      }
    } else {
      const selIndex = selectedIndices.value.indexOf(index);
      if (selIndex !== -1) {
        selectedIndices.value.splice(selIndex, 1);
      } else {
        if (selectedIndices.value.length >= 2) {
          selectedIndices.value.shift();
        }
        selectedIndices.value.push(index);
      }
    }
  }
};

const clearImages = async () => {
  const confirmed = await window.confirm('Are you sure you want to clear all images?');
  if (!confirmed) return;
  images.value.forEach(url => { if(url) URL.revokeObjectURL(url) });
  images.value = [null, null, null, null];
  selectedIndices.value = [];
  zoomLevel.value = 1;
  overlayMode.value = false;
  activeSlot.value = 0;
  lockedBaseIndex.value = null;
  overlayOffset.value = { x: 0, y: 0 };
};

const removeImage = (index: number) => {
  if (images.value[index]) {
    URL.revokeObjectURL(images.value[index]!);
    images.value[index] = null;
    selectedIndices.value = selectedIndices.value.filter(i => i !== index);
    if (lockedBaseIndex.value === index) lockedBaseIndex.value = null;
    activeSlot.value = index;
  }
};

const img1 = computed(() => selectedIndices.value.length > 0 ? images.value[selectedIndices.value[0]] : null);
const img2 = computed(() => selectedIndices.value.length > 1 ? images.value[selectedIndices.value[1]] : null);
const onDragStart = (e: DragEvent, idx: number) => {
  e.dataTransfer?.setData('text/plain', idx.toString());
};

const onDrop = (e: DragEvent, targetIdx: number) => {
  const sourceIdxStr = e.dataTransfer?.getData('text/plain');
  if (!sourceIdxStr) return;
  const sourceIdx = parseInt(sourceIdxStr);
  if (sourceIdx >= 0 && sourceIdx < 4 && images.value[sourceIdx]) {
    if (lockedBaseIndex.value !== null && targetIdx === 0) {
       // If dropping on Base but Base is locked, either update the lock or ignore.
       // It makes sense to update the lock to the dropped image.
       lockedBaseIndex.value = sourceIdx;
    }

    const newIndices = [...selectedIndices.value];
    if (newIndices.length === 0) {
      newIndices[0] = sourceIdx;
    } else {
      newIndices[targetIdx] = sourceIdx;
      if (newIndices[0] === undefined) newIndices[0] = newIndices[1];
    }
    selectedIndices.value = newIndices;
  }
};
// -------------------



const setZoomCenter = async (newZoom: number) => {
  const oldZoom = zoomLevel.value;
  if (oldZoom === newZoom) return;
  
  const panes = [pane1Ref.value, pane2Ref.value].filter(Boolean) as HTMLElement[];
  const paneCenters = panes.map(pane => {
    return {
      pane,
      cx: pane.scrollLeft + pane.clientWidth / 2,
      cy: pane.scrollTop + pane.clientHeight / 2,
    };
  });
  
  zoomLevel.value = newZoom;
  
  await nextTick(); // wait for DOM update of zoom-container dimensions
  
  const ratio = newZoom / oldZoom;
  paneCenters.forEach(({ pane, cx, cy }) => {
    pane.scrollLeft = cx * ratio - pane.clientWidth / 2;
    pane.scrollTop = cy * ratio - pane.clientHeight / 2;
  });
};

const zoomIn = () => setZoomCenter(Math.min(zoomLevel.value + 0.25, 5));
const zoomOut = () => setZoomCenter(Math.max(zoomLevel.value - 0.25, 0.25));
const resetZoom = () => setZoomCenter(1);

const hasAnyImage = computed(() => images.value.some(img => img !== null));

const loadDroppedImages = (imageUrls: string[]) => {
  if (!imageUrls || imageUrls.length === 0) return;

  if (imageUrls.length >= 2) {
    if (images.value[0]) URL.revokeObjectURL(images.value[0]);
    if (images.value[1]) URL.revokeObjectURL(images.value[1]);
    images.value[0] = imageUrls[0];
    images.value[1] = imageUrls[1];
    selectedIndices.value = [0, 1];
    activeSlot.value = 2;
  } else {
    let targetIdx = activeSlot.value;
    if (images.value[targetIdx] !== null) {
      const emptyIdx = images.value.findIndex(img => img === null);
      if (emptyIdx !== -1) {
        targetIdx = emptyIdx;
      }
    }
    if (images.value[targetIdx]) {
      URL.revokeObjectURL(images.value[targetIdx]!);
    }
    images.value[targetIdx] = imageUrls[0];
    if (lockedBaseIndex.value !== null) {
      if (targetIdx !== lockedBaseIndex.value && selectedIndices.value.length < 2) {
        selectedIndices.value[1] = targetIdx;
      }
    } else {
      if (!selectedIndices.value.includes(targetIdx) && selectedIndices.value.length < 2) {
        selectedIndices.value.push(targetIdx);
      }
    }
    activeSlot.value = (targetIdx + 1) % 4;
  }
};

defineExpose({
  loadDroppedImages
});
</script>

<template>
  <div class="image-compare-container" :class="{ 'layout-vertical': isVertical }">
    <!-- Left Workspace Taskbar -->
    <div class="workspace-sidebar glass">
      <div 
        v-for="(ws, index) in workspaces" 
        :key="'ws-'+ws.id" 
        class="workspace-item"
        :class="{ active: currentWsId === ws.id }"
        @click="loadWorkspace(ws.id)"
        :title="'Workspace ' + (index + 1)"
      >
        {{ index + 1 }}
        <button class="remove-ws-btn" v-if="workspaces.length > 1" @click.stop="deleteWorkspace(ws.id)">Å~</button>
      </div>
      <button class="add-ws-btn" @click="createWorkspace" title="New Workspace">
        <span v-html="Icons.Plus"></span>
      </button>
    </div>

    <!-- Main Content -->
    <div class="main-content">
      <!-- Large Images -->
      <div class="large-panes" @wheel.prevent="handleWheel">
        <!-- Hide Pane 1 completely if overlay is active to maximize Pane 2 space -->
        <div class="pane pane-1 glass" v-show="!overlayMode" 
             :class="{ 'grid-bg': showGrid }"
             ref="pane1Ref" 
             @mousedown="handleMouseDown($event, pane1Ref)"
             @scroll="onScroll1"
             @dragover.prevent
             @drop="onDrop($event, 0)"
        >
          <div class="pane-label" v-if="!overlayMode">BASE</div>
          <div class="zoom-container" :style="{ width: zoomLevel * 100 + '%', height: zoomLevel * 100 + '%' }">
            <div v-if="!img1" class="empty-state">Drop or Select Base Image</div>
            <img v-else :src="img1" class="preview-img" draggable="false" />
          </div>
        </div>
        <div class="pane pane-2 glass" 
             :class="{ 'grid-bg': showGrid }"
             ref="pane2Ref" 
             @mousedown="handleMouseDown($event, pane2Ref)"
             @scroll="onScroll2"
             @dragover.prevent
             @drop="onDrop($event, 1)"
        >
          <div class="pane-label" v-if="!overlayMode">COMPARE</div>
          <div class="pane-label" v-else>OVERLAY</div>
          <div class="zoom-container" :style="{ width: zoomLevel * 100 + '%', height: zoomLevel * 100 + '%' }">
            <div v-if="!img2" class="empty-state">Drop or Select Compare Image</div>
            <template v-else>
              <img v-if="overlayMode && img1" :src="img1" class="overlay-img base-img" draggable="false" />
              <img :src="img2" class="preview-img" :class="{ 'overlay-img top-img': overlayMode }" 
                   :style="overlayMode ? { opacity: opacity, transform: `translate(calc(-50% + ${overlayOffset.x}px), calc(-50% + ${overlayOffset.y}px))` } : {}" 
                   draggable="false" />
            </template>
          </div>
        </div>
      </div>


    </div>

    <!-- Right Sidebar -->
    <div class="sidebar glass">
      <!-- Small Images (Always on the right sidebar) -->
      <div class="small-slots vertical-slots">
        <div 
          v-for="idx in [0, 1, 2, 3]" 
          :key="'v-'+idx"
          class="slot glass"
          :class="{ 
            'has-image': images[idx],
            'selected': selectedIndices.includes(idx) && (lockedBaseIndex !== idx || selectedIndices[0] === idx),
            'active-slot': activeSlot === idx
          }"
          @click="handleSlotClick(idx)"
          draggable="true"
          @dragstart="images[idx] && onDragStart($event, idx)"
        >
          <div class="slot-label" :style="{ backgroundColor: slotConfigs[idx].color }">
            {{ slotConfigs[idx].title }}
          </div>
          
          <template v-if="images[idx]">
            <img :src="images[idx]" class="slot-img" draggable="false" />
            <div class="slot-overlay">
              <span class="sel-badge base-badge" v-if="selectedIndices[0] === idx">Base</span>
              <span class="sel-badge compare-badge" v-if="selectedIndices[1] === idx && selectedIndices[0] !== idx">Compare</span>
              
              <button v-if="lockedBaseIndex === null || lockedBaseIndex === idx" class="set-base-btn" @click.stop="setBase(idx)" :class="{ 'is-locked': lockedBaseIndex === idx }">
                {{ lockedBaseIndex === idx ? 'UNBASE' : 'SET BASE' }}
              </button>

              <button class="remove-btn" @click.stop="removeImage(idx)">Å~</button>
            </div>
          </template>
          <template v-else>
            <div class="empty-slot-text">Slot {{ idx + 1 }}</div>
          </template>
        </div>
      </div>

      <!-- Options Panel -->
      <div class="options-panel">
        <div class="hint" v-if="!hasAnyImage">Paste images<br/>(Ctrl+V)</div>
        
        <div class="option-group">
          <button class="compact-btn" @click="showSettings = true" title="Settings">
            <span class="btn-icon" v-html="Icons.Settings"></span> Settings
          </button>
          <button class="compact-btn" @click="isVertical = !isVertical" title="Toggle Layout">
            <span class="btn-icon" v-html="isVertical ? Icons.Columns : Icons.Rows"></span> 
            {{ isVertical ? 'Horizontal' : 'Vertical' }}
          </button>
          <button class="compact-btn danger" @click="clearImages" v-if="hasAnyImage" title="Clear All">
            <span class="btn-icon" v-html="Icons.Trash2"></span> Clear All
          </button>
        </div>

        <div class="option-group">
          <label class="toggle-label" title="Toggle background grid">
            <input type="checkbox" v-model="showGrid" />
            Background Grid
          </label>
        </div>

        <div class="option-group overlay-controls">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <label class="toggle-label" :class="{ 'is-disabled': selectedIndices.length < 2 }">
              <input type="checkbox" v-model="overlayMode" :disabled="selectedIndices.length < 2" />
              Overlay Mode
            </label>
            <button class="compact-btn" style="width: auto; padding: 4px 8px;" v-if="overlayMode" @click="overlayOffset = {x: 0, y: 0}" title="Reset Image Position">
              Reset Pos
            </button>
          </div>
          <input 
            type="range" 
            min="0" 
            max="1" 
            step="0.01" 
            v-model.number="opacity" 
            class="opacity-slider"
            :class="{ 'is-disabled': !overlayMode || selectedIndices.length < 2 }"
            :disabled="!overlayMode || selectedIndices.length < 2"
            title="Adjust Opacity"
          />
          <div class="hint" style="margin-top: 4px;" v-if="overlayMode">Drag overlay image or use Arrow Keys to adjust position</div>
        </div>

        <div class="option-group zoom-controls" v-if="selectedIndices.length > 0">
          <div class="zoom-header">Zoom ({{ Math.round(zoomLevel * 100) }}%)</div>
          <div class="zoom-buttons">
            <button class="compact-btn icon-only" @click="zoomOut" :disabled="zoomLevel <= 0.25">
              <span class="btn-icon" v-html="Icons.Minus"></span>
            </button>
            <button class="compact-btn icon-only" @click="resetZoom">
              <span class="btn-icon" v-html="Icons.RefreshCw"></span>
            </button>
            <button class="compact-btn icon-only" @click="zoomIn" :disabled="zoomLevel >= 5">
              <span class="btn-icon" v-html="Icons.Plus"></span>
            </button>
          </div>
        </div>

      </div>
    </div>
  </div>


  <!-- Settings Modal -->
  <div v-if="showSettings" class="modal-overlay">
    <div class="modal-content glass">
      <h3>Slot Configuration</h3>
      <div class="settings-list">
        <div class="setting-row" v-for="(cfg, idx) in slotConfigs" :key="'cfg-'+idx">
          <span class="setting-idx">Slot {{ idx + 1 }}:</span>
          <input type="color" v-model="cfg.color" class="color-picker" />
          <input type="text" v-model="cfg.title" class="title-input" placeholder="Title" />
        </div>
      </div>
      <div class="modal-actions">
        <button class="compact-btn" @click="showSettings = false">Done</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.image-compare-container {
  display: flex;
  flex-direction: row;
  height: 100%;
  gap: 12px;
}

.workspace-sidebar {
  width: 50px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 12px 0;
  border-radius: 12px;
  flex-shrink: 0;
  box-sizing: border-box;
}

.workspace-item {
  width: 36px;
  height: 36px;
  border-radius: 8px;
  background: rgba(0, 0, 0, 0.2);
  color: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: bold;
  cursor: pointer;
  position: relative;
  transition: all 0.2s;
  border: 1px solid rgba(255,255,255,0.1);
}

.workspace-item:hover {
  background: rgba(255,255,255,0.1);
}

.workspace-item.active {
  background: var(--accent-color, #3b82f6);
  border-color: #60a5fa;
  box-shadow: 0 0 10px rgba(59, 130, 246, 0.5);
}

.remove-ws-btn {
  position: absolute;
  top: -6px;
  right: -6px;
  width: 16px;
  height: 16px;
  background: #ef4444;
  color: white;
  border: none;
  border-radius: 50%;
  font-size: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.2s;
}

.workspace-item:hover .remove-ws-btn {
  opacity: 1;
}

.remove-ws-btn:hover {
  background: #dc2626;
  transform: scale(1.1);
}

.add-ws-btn {
  width: 36px;
  height: 36px;
  border-radius: 8px;
  background: transparent;
  color: var(--text-color);
  border: 1px dashed rgba(255,255,255,0.3);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all 0.2s;
}

.add-ws-btn:hover {
  background: rgba(255,255,255,0.1);
  border-color: rgba(255,255,255,0.6);
}

.main-content {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}

.large-panes {
  flex: 1;
  display: flex;
  gap: 12px;
  min-height: 0;
}

.layout-vertical .large-panes {
  flex-direction: column;
}

.pane {
  flex: 1;
  border-radius: 12px;
  overflow: auto; /* Allow scrolling for zoomed images */
  position: relative;
  background-color: rgba(0,0,0,0.2);
  cursor: grab;
}

.pane.grid-bg {
  background-size: 20px 20px;
  background-image: 
    linear-gradient(to right, rgba(255, 255, 255, 0.1) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(255, 255, 255, 0.1) 1px, transparent 1px);
}

.pane::-webkit-scrollbar {
  width: 8px;
  height: 8px;
}
.pane::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.2);
  border-radius: 4px;
}

.pane-label {
  position: absolute;
  top: 8px;
  left: 8px;
  background: rgba(0,0,0,0.6);
  color: white;
  padding: 4px 10px;
  border-radius: 6px;
  font-size: 0.8rem;
  font-weight: bold;
  letter-spacing: 0.05em;
  z-index: 20;
  pointer-events: none;
}

.zoom-container {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 100%;
  min-height: 100%;
  position: relative;
}

.preview-img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.overlay-img {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.overlay-img.top-img {
  cursor: move;
}

.empty-state {
  color: var(--text-color);
  opacity: 0.5;
  font-weight: bold;
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  pointer-events: none;
  text-align: center;
}

.sidebar {
  width: 160px;
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 12px;
  border-radius: 12px;
  flex-shrink: 0;
  box-sizing: border-box;
}

.options-panel {
  display: flex;
  flex-direction: column;
  gap: 16px;
  margin-top: auto;
}

.hint {
  font-size: 0.85rem;
  color: var(--text-color);
  opacity: 0.7;
  text-align: center;
  padding: 8px;
  background: rgba(0,0,0,0.05);
  border-radius: 8px;
}

.option-group {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.zoom-header {
  font-size: 0.8rem;
  color: var(--text-color);
  text-align: center;
  opacity: 0.8;
  font-weight: bold;
}

.zoom-buttons {
  display: flex;
  gap: 4px;
}

.toggle-label {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 0.85rem;
  cursor: pointer;
  color: var(--text-color);
}

.opacity-slider {
  width: 100%;
}

.compact-btn {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 8px;
  padding: 8px 12px;
  width: 100%;
  box-sizing: border-box;
  background: rgba(0,0,0,0.05);
  font-size: 0.85rem;
  font-weight: bold;
  border-radius: 8px;
  border: 1px solid rgba(128,128,128,0.2);
  color: var(--text-color);
  cursor: pointer;
  transition: all 0.2s;
}

.compact-btn:hover:not(:disabled) {
  background: rgba(255,255,255,0.1);
}

.compact-btn:disabled {
  opacity: 0.3;
  cursor: not-allowed;
}

.toggle-label.is-disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.opacity-slider.is-disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.compact-btn.icon-only {
  padding: 6px;
  justify-content: center;
  flex: 1;
}

.compact-btn.danger {
  color: #ef4444;
}

.compact-btn.danger:hover {
  background: rgba(239, 68, 68, 0.1);
  border-color: rgba(239, 68, 68, 0.3);
}

.btn-icon {
  width: 16px;
  height: 16px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.horizontal-slots {
  height: 130px;
  display: flex;
  gap: 12px;
  flex-shrink: 0;
}

.vertical-slots {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
}

.slot {
  flex: 1;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
  overflow: hidden;
  border: 2px dashed rgba(128, 128, 128, 0.3);
  cursor: pointer;
  transition: all 0.2s;
  min-height: 0;
}

.slot.active-slot::before {
  content: '';
  position: absolute;
  top: 0; left: 0; right: 0; bottom: 0;
  border: 3px solid rgba(255, 255, 255, 0.6);
  pointer-events: none;
  z-index: 20;
}

.slot.has-image {
  border-style: solid;
  border-color: transparent;
}

.slot.selected {
  border: 3px solid var(--accent-color, #3b82f6);
  box-shadow: 0 0 15px rgba(59, 130, 246, 0.5);
  transform: scale(1.02);
  z-index: 2;
}

.slot-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.empty-slot-text {
  color: var(--text-color);
  opacity: 0.3;
  font-size: 0.8rem;
}

.slot-label {
  position: absolute;
  bottom: 0;
  left: 0;
  width: 100%;
  font-size: 0.75rem;
  font-weight: bold;
  text-align: center;
  color: #fff;
  padding: 4px 0;
  text-shadow: 0 1px 2px rgba(0,0,0,0.8);
  pointer-events: none;
  z-index: 5;
}

.slot-overlay {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  background: rgba(0,0,0,0.4);
  opacity: 0;
  transition: opacity 0.2s;
  z-index: 10;
}

.slot:hover .slot-overlay,
.slot-overlay:has(.set-base-btn.is-locked) {
  opacity: 1;
}

.set-base-btn {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  background: rgba(0, 0, 0, 0.7);
  border: 2px solid white;
  color: white;
  font-weight: bold;
  padding: 6px 12px;
  border-radius: 6px;
  cursor: pointer;
  transition: all 0.2s;
  z-index: 20;
  font-size: 0.8rem;
}

.set-base-btn:hover {
  background: white;
  color: black;
}

.set-base-btn.is-locked {
  background: #ef4444; /* Red color to indicate locked */
  border-color: #ef4444;
}

.sel-badge {
  position: absolute;
  top: 4px;
  left: 4px;
  color: white;
  padding: 2px 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 4px;
  font-weight: bold;
  font-size: 0.75rem;
  z-index: 15;
  box-shadow: 0 2px 4px rgba(0,0,0,0.5);
}

.base-badge {
  background: #ef4444;
}

.compare-badge {
  background: #3b82f6;
}

.remove-btn {
  position: absolute;
  top: 4px;
  right: 4px;
  background: rgba(255,0,0,0.8);
  color: white;
  border: none;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: bold;
  z-index: 15;
}

.remove-btn:hover {
  background: rgba(255,0,0,1);
}



.glass {
  background: var(--glass-bg, rgba(255, 255, 255, 0.05));
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
  border: 1px solid var(--glass-border, rgba(255, 255, 255, 0.1));
}

/* Modal Styles */
.modal-overlay {
  position: absolute;
  top: 0; left: 0; width: 100%; height: 100%;
  background: rgba(0,0,0,0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 100;
  backdrop-filter: blur(4px);
}

.modal-content {
  padding: 24px;
  border-radius: 12px;
  display: flex;
  flex-direction: column;
  gap: 16px;
  width: 320px;
  background: var(--glass-bg);
  box-shadow: 0 10px 40px rgba(0,0,0,0.5);
  border: 1px solid var(--glass-border);
}

.modal-content h3 {
  margin: 0;
  font-size: 1.1rem;
  color: var(--text-color);
  text-align: center;
}

.settings-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.setting-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.setting-idx {
  font-size: 0.85rem;
  color: var(--text-color);
  opacity: 0.8;
  width: 48px;
}

.color-picker {
  width: 32px;
  height: 32px;
  padding: 0;
  border: none;
  border-radius: 4px;
  cursor: pointer;
}

.title-input {
  flex: 1;
  padding: 6px 12px;
  background: rgba(0,0,0,0.1);
  border: 1px solid rgba(128,128,128,0.3);
  color: var(--text-color);
  border-radius: 6px;
  font-size: 0.85rem;
}

.title-input:focus {
  outline: none;
  border-color: var(--accent-color);
}

.modal-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 8px;
}
</style>
