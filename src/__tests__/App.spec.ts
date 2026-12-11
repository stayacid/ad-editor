import { describe, it, expect } from 'vitest'

import { mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import App from '../App.vue'

// TextEditor использует <el-color-picker> из Element Plus.
const mountApp = () => mount(App, { global: { plugins: [ElementPlus] } })

describe('App', () => {
  it('mounts and renders the header', () => {
    const wrapper = mountApp()
    expect(wrapper.text()).toContain('Z Route Redemption')
  })

  it('renders the editor section', () => {
    const wrapper = mountApp()
    expect(wrapper.text()).toContain('Редактор текста')
  })

  it('renders the history column placeholder', () => {
    const wrapper = mountApp()
    expect(wrapper.text()).toContain('История')
  })
})
