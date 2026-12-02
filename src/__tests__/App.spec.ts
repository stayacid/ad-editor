import { describe, it, expect } from 'vitest'

import { mount } from '@vue/test-utils'
import App from '../App.vue'

describe('App', () => {
  it('mounts and renders the header', () => {
    const wrapper = mount(App)
    expect(wrapper.text()).toContain('Z Route Redemption')
  })

  it('renders the editor placeholder', () => {
    const wrapper = mount(App)
    expect(wrapper.text()).toContain('Окно ввода текста')
  })

  it('renders the history column placeholder', () => {
    const wrapper = mount(App)
    expect(wrapper.text()).toContain('История')
  })
})
